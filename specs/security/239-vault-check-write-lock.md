---
id: '239'
slug: vault-check-write-lock
area: security
status: shipped # draft | approved | shipped | superseded
author: Claude Code
created: 2026-12-25
approved: 2026-12-25
shipped: 2026-12-26
impl_pr: 'direct to main, c8ce24e, 628721f, 07639bd, 888357a'
supersedes:
constitution_satisfies:
  - '§2.1'
  - '§2.2'
  - '§5.1'
  - '§5.2'
constitution_overrides:
---

# Spec 239: Lock direct writes to the vault check

## Problem

A signed-in session, with the vault locked, can clear or replace `users_profile.vault_check_v2`
through the Supabase Data API. The row policies for UPDATE
(`supabase/migrations/20260411150000_init.sql:134`) and INSERT
(`supabase/migrations/20260414000000_add_profile_insert_policy.sql`) limit the row, not the columns,
and no migration narrows the table grants. This skips the reset route's 10-minute sign-in check and
its limit of 3 per 15 minutes (`src/app/api/vault/route.ts:100-121`). Production grants have not
been checked, and nothing was exploited. Already recorded in the spec 232 threat model ("Signed in,
vault locked") and at `docs/audit/2026-10-08-tooling-tests-docs-review.md:346`.

The effect is disruption, not reading:

- **Clear it:** a vault reset. The purge trigger deletes capture keys, the capture keypair and
  unfiled taps.
- **Replace it:** the owner's PIN stops working, and the capture actions open to the attacker's key.

Old ciphertext stays closed. A reset followed by the same PIN gives the same DEK, so stored
financial data opens again. The same session can already delete financial rows directly, so this
closes one hole. It does not make a stolen session harmless.

## Constitution check

- Satisfies: `§2.1` (no change to encryption), `§2.2` (`/api/vault` owns the DEK lifecycle),
  `§5.1` (PIN and DEK handling unchanged), `§5.2` (RLS stays on, column grants are added on top).
- `§2.3` is not weakened. The vault route is where the DEK session starts. The `service_role` RPC
  pattern is the one `reserve_vault_unlock` already uses.
- Overrides: none. No HARD rule changes, no governance amendment, no new dependency.
- Not eligible for the `§7.4` audit path, because it has migrations. It needs explicit approval.

## Solution shape

Two migration files, named with the next free numbers at build time.

### Migration A: two functions (additive)

Both are `SECURITY DEFINER` with `search_path ''`. `EXECUTE` is revoked from `PUBLIC`, `anon` and
`authenticated`, and granted to `service_role` only.

- `vault_initialize(p_user_id uuid, p_email text, p_vault_check text) returns text`
  - Rejects a null or empty check.
  - Inserts the row if missing (`ON CONFLICT (id) DO NOTHING`).
  - Sets `vault_check_v2` and `vault_version = 2` only where `vault_check_v2 IS NULL`.
  - Returns the check now stored. A concurrent loser waits on the row lock, updates nothing and gets
    the winner's check. It never overwrites.
- `vault_reset(p_user_id uuid) returns void`
  - Sets `vault_check_v2` to null and `vault_version` to 1. The existing purge trigger still fires
    (`supabase/migrations/20261223000223_expense_capture_inbox.sql:247-251`).
  - A missing row succeeds silently, as today.

### App

- `src/integrations/services/security-rpc.ts`: two wrappers on the existing private service
  credential facade.
- `src/app/api/vault/route.ts`: call the wrappers in place of the direct writes (lines 123-126 and
  195-243).
  - Reset order is unchanged: `getUser`, fresh sign-in check, rate limit, then reset.
  - Unlock reserves an attempt before anything else, then runs `canaryOpens` on the returned check.
  - User id and email come from the verified session, never from the request body.
  - An RPC failure fails closed with the existing opaque messages.
  - Reads stay on the user session client.
- No UI change and no extra step for the owner.

### Migration B: the lock (one transaction)

- `REVOKE INSERT, UPDATE ON public.users_profile FROM PUBLIC, anon, authenticated;`
- `GRANT UPDATE (birth_year, is_nsman, residency_status, updated_at) ... TO authenticated;`
- `SELECT` is unchanged. RLS policies stay as the row limit.
- It ends with a `DO` block that raises, which rolls everything back, if `has_column_privilege`
  shows that `anon` or `authenticated` can still INSERT or UPDATE `vault_check_v2`, or that
  `authenticated` lost UPDATE on any of the four columns. A `REVOKE` by a role that did not make the
  grant can do nothing without an error.

`name`, `email`, `image`, `created_at`, `vault_check` and `vault_version` also stop being
session-writable. Nothing in the app writes them outside the vault route. Columns added later are
closed to session writes by default. That is a benefit, and something to remember.

The other writers keep working, because they touch only the four granted columns: `upsertProfile`
(`src/features/profile/actions/profile-actions.ts:28-43`), `restore_personal_data` (`SECURITY
INVOKER`, latest in `20261219000222_remove_personal_recurring_rulebooks.sql:48-55`), and
`updateNsman` on the local branch `impl/236b-tax-reliefs` (it also needs `SELECT` on `id`, which is
unchanged).

### Rollout

1. Owner runs migration A in the Supabase SQL Editor.
2. Push and deploy the app.
3. On production, check unlock and a profile save. An existing vault's unlock does not call either
   new function, so also check first unlock and reset with a throwaway account. Never test reset on
   the owner's real vault.
4. Owner runs the grants query below.
5. Owner runs migration B.
6. Repeat unlock and profile save.

The gap stays open until migration B has run. If B runs before the app deploy, first unlock and
reset fail; normal unlock and stored data are not affected.

### Grants query (owner, read-only)

Run before and after migration B. It reveals no user data.

```sql
SELECT r.role_name, a.attname AS column_name,
  has_column_privilege(r.role_name, 'public.users_profile', a.attname, 'INSERT') AS can_insert,
  has_column_privilege(r.role_name, 'public.users_profile', a.attname, 'UPDATE') AS can_update
FROM (VALUES ('anon'), ('authenticated')) AS r(role_name)
CROSS JOIN pg_catalog.pg_attribute AS a
WHERE a.attrelid = 'public.users_profile'::regclass AND a.attnum > 0 AND NOT a.attisdropped
ORDER BY r.role_name, a.attnum;

SELECT relowner::regrole, relacl
FROM pg_catalog.pg_class
WHERE oid = 'public.users_profile'::regclass;
```

- Expected before: `can_insert` and `can_update` are true for both roles on every column (assumed
  from Supabase default grants, not yet checked).
- Expected after: everything is false for `anon`. For `authenticated`, `can_insert` is false
  everywhere and `can_update` is true only on the four granted columns.

## Out of scope

- **Offline PIN guessing is not fixed.** A session that can read ciphertext can guess the 6-digit
  PIN offline, past the unlock limit. The owner accepted this risk on 2026-06-02
  (`docs/audit/2026-06-02-project-audit-roadmap.md:29`, spec 007), to be reopened only for
  multi-user use or more sensitive data. Households of up to four accounts have shipped since.
  Hiding the canary would not help, because any encrypted row works for guessing.
- Direct delete or overwrite of financial rows by a signed-in session (existing RLS policies).
- The fresh sign-in check reads the user-wide `last_sign_in_at`, so a stolen session can use the
  reset route within 10 minutes of the owner signing in anywhere. Unchanged.
- Editing the historical wording in spec 232.
- `profile-actions.ts` is edited on `impl/236b-tax-reliefs`. This spec does not edit it.

## Acceptance

- [x] `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test:ci` and `pnpm build` green
      (all passed on `54a4c798`, which contains this spec; `test:ci`: 425 files, 5414 tests)
- Test-only: the time limit in `statement-review.test.tsx` is raised to 30s, with the owner's OK
  (2026-12-25), so the `test:ci` gate can pass.
- [x] Vitest (`test/api/vault.test.ts`):
  - the vault route uses the RPCs and never writes `users_profile` through the session client
  - reset with a stale sign-in, or when rate limited, is refused without calling the RPC
  - first unlock works
  - losing a first-unlock race with a wrong key gives 401
  - an RPC failure sets no cookie
- [x] New database test on synthetic PostgreSQL, in the style of
      `supabase/tests/233-capture-inbox.mjs` with Supabase-like default grants, applying the real
      migrations:
  - before B, a direct write of `vault_check_v2` as `authenticated` succeeds (proves the test sees
    the gap)
  - after B, UPDATE or INSERT of `vault_check_v2` as `authenticated` is denied (null, another value,
    and combined with an allowed column)
  - profile save and `restore_personal_data` still work
  - `anon` and `authenticated` cannot execute the two functions
  - two concurrent initializers leave one winner and both get the same check
  - reset fires the capture purge
  - the migration B guard raises when a grant survives

  All cases passed three times in a row on 2026-12-28 with
  `node supabase/tests/239-vault-check-write-lock.mjs`. The concurrent case now sends the first
  initializer's COMMIT only after the second is seen waiting on it, in place of a fixed 8 second
  hold that a busy host could outlast.

- [x] The existing 233 database test still passes
- [x] `grep` confirms no other app or SQL writer of the closed columns
- [x] Manual (owner): grants query before and after, unlock, profile save

## Risk & reversibility

- **Blast radius**: first unlock, vault reset and profile saves, for all accounts.
- **Reversibility**: reversible. Neither migration changes data.
- **Backout plan**: after B, restore the table grants **first**
  (`GRANT INSERT, UPDATE ON public.users_profile TO authenticated;`), then revert the app. The two
  functions can stay. Per `§8.2`, agents do not run these in production.

## Open questions

- [x] Q: Approve spec 239? Recommended: yes. Owner: Clarence. A: "Approve 239" (2026-12-25)
- [ ] Q: Separate from this spec: reopen the accepted offline PIN guessing risk now that households
      exist, as its own spec? A "no" does not block 239. Owner: Clarence. A:

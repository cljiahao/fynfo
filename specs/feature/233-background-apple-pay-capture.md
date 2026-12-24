---
id: '233'
slug: background-apple-pay-capture
area: feature
status: approved # draft | approved | shipped | superseded
author: Claude Code
created: 2026-12-23
approved: 2026-12-23 # YYYY-MM-DD, set on approval
shipped: # YYYY-MM-DD, set on impl merge
impl_pr: # link to impl PR, set on shipped
supersedes:
constitution_satisfies:
  - '§2.1'
  - '§2.2'
  - '§2.3'
  - '§2.6'
  - '§2.7'
  - '§3.1'
  - '§4.1'
  - '§5.1c'
  - '§5.2'
  - '§5.4'
  - '§6.3'
constitution_overrides: [] # the HARD changes are made by spec 232
---

# Spec 233: Background Apple Pay capture

## Problem

A tap opens Safari on `/dashboard/expenses/capture#amt=...` and, after the idle lock, asks for the
PIN before anything is saved. The owner wants a tap saved in the background: no browser, no PIN.

## Constitution check

- Depends on `specs/governance/232-capture-write-key-carve-out.md` (§2.1, §2.2, §2.3, §5.1c). Do not
  implement before 232 is approved and merged; §2.2, §2.3 and §5.1c above refer to the amended text.
- Filing is an ordinary server action: `requireUserId()` then the DEK (§2.3). New tables ship RLS
  (§5.2). Nothing filters or sorts on sealed columns (§5.4). No new dependency (§3.1). Migration is
  forward-only (§6.3).
- `'use client'` (§2.5): the key manager and inbox banner need interaction, unlock state and React
  Query.

## Solution shape

Flow: Shortcut `POST /api/capture` with a capture key; the server seals the capture to the user's
capture public key and stores it; the next unlocked session opens the inbox and files expenses.

**DEK check** (used throughout): the session DEK opens the current `vault_check_v2`.
`getVaultDekSession` only reads the cookie (`src/lib/keystore.ts`), so a device still unlocked from
before a vault reset holds the old DEK for up to 6 hours. Every capture mutation (create, revoke,
discard, hold, file, add-held and reset-on-mismatch) passes it after `requireUserId()` and
`getVaultDekSession()`, once per action call, before the first write. If the DEK does not open the
canary (or the canary is null), delete the `fynfo_vault_dek` cookie, report the vault as locked and
change nothing. If the canary cannot be read, change nothing. The check moves from
`src/app/api/vault/route.ts` to `src/lib/vault-canary.ts` so both callers share it.

### 1. Capture key

- `fynfo_cap_` + 32 random bytes, base64url. A bearer secret, because Shortcuts cannot produce the
  Ed25519 signatures `/api/v1` uses (`src/lib/api-v1/guard.ts:121-149`).
- Sent as `Authorization: Bearer <key>`, never in a URL. Stored as SHA-256 hex only (the secret is
  high-entropy, so no slow hash). Shown once.
- At most two active keys per user, so rotation has no gap. No expiry; Settings shows last used.
- Create, rotate and revoke in Settings, Advanced
  (`src/app/dashboard/settings/_sections/advanced-section.tsx`), through server actions that pass
  the DEK check and then call `service_role` RPCs. Revocation is one-way. Revoke offers to discard the
  pending entries that key sent.

Spec 235 supersedes "Create, rotate and revoke in Settings, Advanced" and "Settings shows last used":
keys are managed only in the Apple Pay setup sheet on Spending.

### 2. Capture keypair

- A dedicated X25519 pair, not the journal pair: separate carve-out, separate lifecycle. It reuses
  `seal`, `open` (`src/lib/sealed-box.ts:144,169`) and the create-once pattern of
  `ensureJournalPrivateKey` (`src/features/investment-api/actions/journal-keys.ts:50`). Created with
  the first capture key.
- Private key stored only wrapped under the DEK, with domain separation: `wrapCapturePrivateKey` and
  `unwrapCapturePrivateKey` (`src/lib/capture-keypair.ts`) use AES-256-GCM with the DEK and AAD
  `fynfo-capture-key-v1:<user_id>`. The label is a constant in `src/lib/crypto-constants.ts`;
  `user_id` comes from the verified session. `wrapJournalPrivateKey` is not reused: it is plain
  `encryptPayload` (`sealed-box.ts:214`), so any DEK ciphertext of 32 base64 bytes passes it,
  including a merchant name that an attacker sent as a tap and then copied from `expense_records`.
  AAD rather than an HKDF subkey: it gives the same separation here with no second key to derive.
- **Key-swap check:** on every unlock (and while unlocked on each inbox run) and before creating a
  key, unwrap the private key and compare the public key derived from it with the stored one, even
  when the inbox is empty. A failed read is not a failure of the key and deletes nothing.
- On a mismatch or an unwrap failure, the reset is a mutation, so it needs the DEK check: a stale
  DEK also fails to unwrap. Only when the check passes does one RPC delete the keypair and inbox and
  revoke the keys, only if the stored public key is still the one that was checked, and the owner is
  warned.
- **Creating:** creating a capture key, including the first keypair, needs the DEK check, so a stale
  DEK cannot wrap a new keypair. The create RPCs also receive the `vault_check_v2` value that passed
  it. Under the per-user lock they read the user's `users_profile` row `FOR SHARE` and, if the stored
  value differs, create nothing and the action fails as a failed DEK check. The row lock makes a
  concurrent reset wait, so its trigger removes whatever was just created.
- Cost per unlock: one keypair row, one AES-GCM unwrap, one X25519 derivation, no history read. It
  runs inside the inbox action (section 5), after the reveal, so it adds no time to unlock itself
  and one server action to the serial queue (150-250 ms each in the spec 226 capture).
- PIN change: no PIN change feature exists today. Any future one must re-wrap this private key.
- PIN recovery key (§5.1b, unbuilt): it restores the same DEK, so nothing changes.
- Vault reset (`src/app/api/vault/route.ts:147-150`) leaves the wrapped key unopenable. A database
  trigger on `users_profile`, when `vault_check_v2` changes to null, removes the user's inbox, keys
  and keypair. It is `SECURITY DEFINER` with an empty `search_path` and `EXECUTE` revoked from
  `public`, `anon` and `authenticated`. The owner then creates a new key and pastes it into the Shortcut.

### 3. Endpoint `POST /api/capture`

- Body, `application/json`, strict Zod, cap 2 KB: `amt` (string), `cur`, `merchant`, `at`
  (optional), `cat` (optional, at most 64 characters). The amount, currency, merchant and time rules
  of `captureFragmentSchema` (`src/features/expenses/lib/capture.ts:76-118`) move to
  `src/lib/capture-fields.ts`, shared by route and page. It holds no category list: the route keeps
  `cat` as a raw string and the expenses feature resolves it at filing, so `src/lib` imports nothing
  from a feature (§2.6).
- When `at` is absent the route stamps Singapore time (`+08:00`). It must not use the page default:
  `captureTimestamp()` uses the runtime's zone (`capture.ts:38-45,115`), which is UTC on Vercel and
  would file early-morning taps on the previous day.
- Order: `rejectUnsafeRequest(json, maxBodyBytes)`; per-IP limit 30/min using `clientRateKey`;
  key lookup; per-key limits 20/min and 200/day; bounded body read; validate; pad the JSON to a fixed
  1536 bytes; seal; insert. Limits use `consumeRateLimit` and fail closed.
- Responses: `200 {"result":"ok"}` for a stored capture, held or not. Every failure is
  `{"result":"error"}` with status 400, 401 (unknown and revoked look identical), 403, 413, 415,
  429 (limit or full inbox) or 503. The route replaces the body of a `rejectUnsafeRequest` denial
  (403, 413, 415) with its own, keeping the status.
- Inbox cap 200 pending per user; a full inbox rejects rather than evicting, so fake entries cannot
  push out real ones. Held rows count. A per-user advisory transaction lock makes the cap hold under
  concurrent inserts. Retention 90 days, pruned on insert for that user.
- Logging: `withLogging` records label, method, path, status and duration only
  (`src/lib/utils/with-logging.ts`). Add error codes only; never body, merchant, amount or key.
- Cookie-less requests: `src/lib/request-guard.ts:24-30` already passes a request with neither
  `Sec-Fetch-Site` nor `Origin`. `src/proxy.ts` does **not**: an unauthenticated `/api/` request gets
  401 (`proxy.ts:121-123`). Add an exact-path bypass for `/api/capture` beside the `/api/v1/` one
  (`proxy.ts:68`).

### 4. Idempotency

- `deriveCaptureId` is an HMAC keyed by the DEK (`src/features/expenses/lib/capture-id.ts:9-22`),
  which the server lacks at ingest.
- At ingest: `dedupe_tag` = HMAC-SHA256, keyed by the presented capture key, over amount cents,
  currency, lower-cased trimmed merchant and the minute of `at`. Not unique. If a pending row has
  the same tag, the new row is stored and held as "Possible duplicate". Nothing is dropped.
- At filing: the expense id is `deriveCaptureId(dek, { amountCents, merchant, card: '', at })`, the
  same function as the link flow, and the row carries the same `capture` marker, so captured-tier
  statement matching works unchanged (`src/features/import-review/lib/saved-matches.ts:104`). For a
  foreign entry `amountCents` is the SGD amount the owner enters, as on the capture page.
- **Possible duplicate** (held, not filed), when any of these is true. Both checks include rows
  filed earlier in the same run:
  - the derived id already exists (same minute, including a tap also sent through the old link);
  - a captured expense has the same cents and merchant within 10 minutes;
  - a saved expense **without** a capture marker (statement import, quick-add, manual) has the same
    cents dated within ±`CAPTURE_FLAG_WINDOW_DAYS` (7, `saved-matches.ts:23`) of the tap, either
    side, as `saved-matches` measures the gap, so a late-filed tap does not duplicate an imported
    row. Captured expenses are not subject to this rule.
- A held duplicate offers Add and Discard. Add files it under a random id, as "Save as new anyway"
  does today (`capture-confirm.tsx:282,309`; `capture-actions.ts:24`), so a genuine second purchase
  is kept.
- A repeat of an entry the owner has removed files it again.

### 5. Filing on unlock

- Server action `runCaptureInbox()`: `requireActionContext()`; the key-swap check (section 2); then,
  if there are no unheld rows, no history read. Otherwise it passes the DEK check before it holds or
  files anything, processes up to 50 **unheld** rows, oldest first, returns the held rows for display and reports `hasMore` (unheld rows remain).
- `use-capture-inbox.ts` calls it again while `hasMore` is true, one call at a time, and stops on an
  error or a call that neither filed nor held anything.
- A held state and reason are persisted on the row: `needs-amount` (foreign currency),
  `possible-duplicate` or `unreadable` (open or schema failure; Discard only). Only unheld rows are
  filed, so held rows never block newer taps, and a held duplicate stays held after the original is
  removed until the owner chooses Add or Discard.
- Category: the sent `cat`, else `suggestCategoryForMerchant` over decrypted history
  (`src/features/expenses/lib/merchant-category.ts:13`), else `other`. Date as in
  `capture-actions.ts`: the first ten characters of `at`.
- Each entry is filed by one RPC that locks the inbox row and, in one transaction, inserts the
  expense and removes the row. If the id already exists it keeps the row and marks it
  `possible-duplicate`. A row already gone is a no-op, so two tabs cannot file it twice, and a
  failure leaves the row for the next run.
- Trigger: `<CaptureInbox />` in `src/app/dashboard/layout.tsx`, inside `PageHydrationProvider`, as
  the first child of `<main>` above `{children}` (line 41). It mounts on every unlock, and runs again
  when the tab becomes visible (at most once a minute).
- Refetch cost (specs 226, 229, 230): on Home it starts only after `usePageHydrated()`
  (`src/lib/page-hydration.tsx:41`), with the same bounded fallback the summary publisher uses; off
  Home after first paint. When something was filed it invalidates `EXPENSE_KEY` once after the last
  batch, causing at most one extra expense read and whatever the publisher does for changed
  expenses. When nothing was filed it invalidates nothing. A vault lock mid-run is silent.

### 6. What the owner sees

- No instant Undo. A banner on any dashboard page says "N taps saved", expands to merchant, amount,
  date and category, and offers Remove (`deleteExpense`) per row and a link to Spending. The list
  lasts for the session; filed rows keep the "Captured" badge in the table.
- Held entries stay in the banner across sessions until resolved. A foreign one asks for the SGD
  amount (also when it is held as a duplicate); the marker is `sgd: false`, as today.

### 7. Shortcut

1. Shortcuts, Automation, New, **Transaction**. Pick the cards. Choose **Run Immediately**.
2. Add **Get Contents of URL**: `https://<your fynfo address>/api/capture`.
3. Method **POST**. Header `Authorization` = `Bearer <your capture key>`.
4. Request Body **JSON**, three **Text** fields: `amt` = Amount, `cur` = Currency,
   `merchant` = Merchant.
5. Add **Get Dictionary Value**: key `result` from Contents of URL.
6. Add **If** Dictionary Value **is not** `ok` (or has no value), then **Show Notification** "Fynfo
   did not save this tap". Remove the old Open URLs action.

Success is silent. A rejected request shows the notification. Offline, Get Contents of URL is
expected to stop the Shortcut with an iOS error, and the tap is not retried; the statement import
remains the backstop.

Needs an owner device test (not verifiable here): the automation running with the phone locked; the
header and JSON content type being sent; the notification appearing when `result` is missing or
not `ok`; the format of Amount and Currency in a Text field (digits
only, or with a symbol); what appears when offline or on a non-200 status.

The iCloud install link (`CAPTURE_SHORTCUT_INSTALL_URL`, `src/features/expenses/constants.ts`) must
not contain a capture key. Share a copy whose `Authorization` header holds a placeholder; the user
installs it, then pastes their own key into that header. Check the shared copy before publishing
the URL.

### 8. Existing link flow

Kept unchanged as a manual fallback until the device test passes (see Open questions). Do not run
both automations.

### 9. Migration outline (no files yet)

| Table                      | Columns                                                                                                          | `authenticated` (RLS: own rows) |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| `expense_capture_keypairs` | `user_id` PK, `public_key`, `wrapped_private_key`, `created_at`                                                  | select only                     |
| `expense_capture_keys`     | `id`, `user_id`, `key_hash` unique, `created_at`, `last_used_at`, `revoked_at`                                   | select only, without `key_hash` |
| `expense_capture_inbox`    | `id`, `user_id`, `key_id`, `sealed` (length cap), `dedupe_tag`, `held_reason` (nullable, checked), `received_at` | select only                     |

- Every `user_id` references `auth.users` with `ON DELETE CASCADE`; RLS on in the same migration; all
  default grants revoked first. No table has a write grant.
- All RPCs are `SECURITY DEFINER`, empty `search_path`, `EXECUTE` for `service_role` only (precedent
  `20261128000205_invest_journal_key_write.sql:17-36`).
  - Route: `capture_authenticate(key_hash)` returns key id and public key only;
    `capture_ingest(key_id, dedupe_tag, sealed)` derives the user from the key, rechecks revocation,
    takes the per-user lock, enforces the cap, prunes, sets the hold on a matching tag, inserts and
    stamps `last_used_at`.
  - Server actions, after the DEK check, with `p_user_id` from the verified session and every row
    matched on it: create keypair (never overwrites), create key (two-active cap; both creates take
    the per-user lock and compare the canary, section 2), revoke key (sets `revoked_at` once), discard, hold, file, and reset-on-mismatch.
- Trigger for vault reset (section 2).
- **Backup/restore:** inbox, keys and keypair are not exported; filed expenses are. Restore does not
  touch them. Pending entries (held or not) are therefore missing from a backup: the export card
  (`src/features/profile/components/export-data-card.tsx`) warns with their count.
- **Account deletion:** cascade removes all three.

### 10. Implementation slices

S1 first; S2, S3, S4 may then run in parallel; S5 last. No file appears in two slices.

| Slice                     | Files                                                                                                                                                                                                                                                                                                                                                                                                                 | Tests                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S1 foundation             | migration; `src/integrations/services/capture-rpc.ts` (all wrappers, including revoke, discard, hold, file); `src/lib/capture-fields.ts` and `lib/capture.ts`; `src/lib/capture-keypair.ts` (wrap, unwrap, create and swap check); `src/lib/crypto-constants.ts` (wrap label); `src/lib/vault-canary.ts` and `src/app/api/vault/route.ts` (shared canary check); `src/lib/sealed-box.ts` (public-from-private helper) | no `authenticated` writes; RPC behaviour on a local DB; two-key and inbox caps under concurrent calls; vault reset with keys and inbox rows present removes all; swap and unwrap failure reset; plain `encryptPayload` ciphertext, or a wrap for another user, is rejected as a wrapped key; a stale DEK on mismatch locks the session and deletes nothing; a stale DEK creates no keypair and locks the session; a create RPC given a canary that no longer matches creates nothing; existing capture tests unchanged |
| S2 ingest                 | `src/app/api/capture/route.ts`; `src/lib/capture-ingest.ts`; `src/proxy.ts`; `src/lib/constants/routes.ts`                                                                                                                                                                                                                                                                                                            | auth, revoked, limits, size, schema, body for every status, `+08:00` stamp, padding, same-tag hold, no plaintext in logs, proxy bypass is exact-path                                                                                                                                                                                                                                                                                                                                                                   |
| S3 keys and export notice | `src/features/capture-keys/**`; `advanced-section.tsx`; `export-data-card.tsx`                                                                                                                                                                                                                                                                                                                                        | locked vault refused; a stale DEK creates no key or keypair and deletes the DEK cookie; a stale-DEK revoke or discard changes nothing and deletes the cookie; secret returned once, only hash stored; revoke and discard; export warning                                                                                                                                                                                                                                                                               |
| S4 filing                 | `capture-inbox-actions.ts`, `use-capture-inbox.ts`, `capture-inbox.tsx` and barrels in `src/features/expenses`; `src/app/dashboard/layout.tsx`                                                                                                                                                                                                                                                                        | id equals link-flow id; a stale-DEK discard, hold, file or add changes nothing and deletes the cookie; concurrent runs file once; partial failure; held rows do not block; each duplicate rule, including within one run; held stays held; Add files a distinct id; foreign id uses the SGD amount; empty inbox still checks the key; `hasMore` loop ends; Home waits for hydration                                                                                                                                    |
| S5 help                   | `capture-shortcut-help.tsx`; `apple-pay-setup.tsx`                                                                                                                                                                                                                                                                                                                                                                    | help text shows the steps, including pasting the key after install, and never a real key                                                                                                                                                                                                                                                                                                                                                                                                                               |

The migration must be applied to production before S2 to S4 deploy; the owner runs it.

## Out of scope

- Face ID or passkey unlock; any key that reads data or unlocks the vault.
- Offline retry in the Shortcut, push notifications, budgets from unfiled captures.
- Changes to statement matching, the `/api/v1` surface or the device-local pending queue
  (`capture-queue.ts`).
- Removing the link flow.

## Acceptance

- [ ] `pnpm check` green
- [ ] `pnpm test:ci` green; new tests cover the slice table
- [ ] `pnpm build` green
- [ ] With the vault locked and no cookies, a valid POST returns `ok` and stores one sealed row; the same POST again stores a second row held as possible duplicate
- [ ] No route or action accepts the capture key except `/api/capture`
- [ ] Next unlock files the expense once, with the Captured badge; statement import recognises it
- [ ] Manual (owner, iPhone): the device tests in section 7
- [ ] Manual (owner): network capture after unlock shows one added server action when nothing is pending; after filing, at most one extra expense read
- [ ] Spec hash matches at impl PR time

## Risk & reversibility

- **Blast radius**: a new session-less write route, the proxy, the dashboard layout and expense rows.
  A wrong proxy rule could expose another route; a wrong filing rule could duplicate or lose a tap.
  The statement import stays the source of truth.
- **Reversibility**: `git revert`. The migration is additive; new tables can stay unused.
- **Backout plan**: revoke all keys, point the Shortcut back to Open URLs, revert. File or note any
  pending entries first, since nothing else can open them.

## Decisions

- The 7-day same-cents hold applies only to saved expenses without a capture marker (owner).
  Captured expenses keep the 10-minute same-merchant rule.

## Open questions

- [x] Q: Keep the link-based flow? — Owner: Clarence — A: Recommended keep until the device test passes, then remove it in a follow-up if unused. (owner approved 2026-12-23)
- [x] Q: Dedicated capture keypair or reuse the journal keypair? — Owner: Clarence — A: Recommended dedicated. (owner approved 2026-12-23)
- [x] Q: Key expiry? — Owner: Clarence — A: Recommended none; expiry would stop capture silently and the key can only write. (owner approved 2026-12-23)
- [x] Q: File SGD taps automatically, or hold everything for review? — Owner: Clarence — A: Recommended file automatically, matching today's auto-save. (owner approved 2026-12-23)
- [x] Q: Inbox cap 200 and retention 90 days? — Owner: Clarence — A: Recommended yes; entries unopened for 90 days are removed and the statement import covers them. (owner approved 2026-12-23)

---
id: '209'
slug: encrypted-backup-and-pin-recovery
area: security
status: approved # draft | approved | shipped | superseded
author: Claude Code
created: 2026-12-01
approved: 2026-12-01 # owner (Clarence) approved in chat with all recommended answers; Part A only is implementable; Part B waits for the §5.1b governance spec and its migration approval
shipped:
impl_pr:
supersedes: '091' # the export/restore contract in 091 is folded into Part A; 091 stays as the evidence record until this is approved
constitution_satisfies:
  - '§2.1'
  - '§2.2'
  - '§2.3'
  - '§5.1'
  - '§5.1a'
  - '§5.2'
  - '§5.4'
  - '§6.3'
  - '§7.1'
constitution_overrides: [] # none requested; §5.1 changes go through the amendment in Part B, not an override
---

# Spec 209: Encrypted backup with proven restore, and a PIN recovery key

Roadmap Phase 4 (`docs/audit/2026-10-24-roadmap.md`): DS1 encrypted backup and DS2 PIN recovery key. Two parts, separable. Part A needs no constitution change. Part B touches a HARD rule and a migration, both owner-only.

## Problem

1. **The export is plaintext.** `src/features/profile/hooks/use-export-data.ts` decrypts every domain through server actions and downloads `ExportData` (`src/features/profile/lib/export-data.ts:42`, envelope `{ version, app: 'fynfo', exportedAt, data }`) as readable JSON. Anyone who gets the file reads the whole ledger, which undoes the zero-knowledge model (§2.1) at the one place data leaves the vault. There is also no restore: the file cannot rebuild a vault, so it is not a backup (see draft 091).
2. **A forgotten PIN orphans every record.** The DEK is `PBKDF2(PIN, userId)` (`src/lib/client-crypto.ts:25`, 600000 iterations, `src/lib/crypto-constants.ts`). The only escape today is `DELETE /api/vault` (`src/app/api/vault/route.ts:111`), which nulls `vault_check_v2` and sets `vault_version = 1`. The ciphertext stays but can never be opened again. Password recovery (spec 094) explicitly cannot help.

## Constitution check

- Satisfies: `§2.1` (backup and recovery blob are ciphertext only; server never holds an unwrap key), `§2.2`/`§2.3` (all writes are server actions after `requireUserId()` then `getVaultDekSession()`), `§5.1a` (same wrap-at-rest pattern as `K_h`), `§5.2` (RLS on every new table or column), `§5.4` (new columns are opaque blobs, never filtered or sorted by Supabase), `§6.3` (forward-only migration).
- **HARD rule touched: `§5.1` PIN/DEK invariants (Part B only).** The bullets "DEK lives only in HttpOnly cookie and process memory" and "DEK derivation: PBKDF2 with Supabase user ID as salt" are not changed, but a DEK-wrapped-by-recovery-key blob persisted server-side is a new at-rest form of the DEK. Per `§7.1` that needs a constitution amendment, a `specs/governance/` spec and explicit owner approval before this spec can be approved. Proposed amendment text: "**§5.1b `HARD` Recovery key invariant.** A client-generated recovery key may wrap the DEK. Only the wrapped blob is stored; the recovery key is shown once, never stored or logged server-side, and the server MUST NEVER hold an unwrapping key." Mirrors `§5.1a`. This spec does not draft or apply the amendment; it is owner-only (`AGENTS.md` §0.3, §8).
- Part B also needs a Supabase migration (new column or table), owner-approved (`AGENTS.md` §0.3).
- Part A needs neither; it is ordinary feature work once this spec is approved.

## Prior art and sources

- OWASP Password Storage Cheat Sheet: Argon2id preferred (m=19 MiB, t=2, p=1); PBKDF2-HMAC-SHA256 at 600,000 iterations only where FIPS is required. https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html
- MDN `SubtleCrypto.wrapKey`: AES-KW (RFC 3394) needs no IV but has no associated data; AES-GCM needs a unique IV per wrap and supports AAD. https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto/wrapKey
- 1Password Emergency Kit: a printable sheet holding a high-entropy Secret Key and account details, kept apart from the device. https://support.1password.com/emergency-kit/ (the page does not state the key format; Fynfo does not copy it)
- Bitwarden emergency access: the user key is encrypted to another party's public key and the vendor cannot read it; recovery therefore needs a client-held secret. https://bitwarden.com/help/emergency-access/
- Local-only restore target: `specs/infra/147-local-test-stack.md`.

## Solution shape

### Part A: encrypted backup and proven restore (DS1)

**Decision: encrypt under a user passphrase, not the DEK.**

| Option                               | Pro                                                                       | Con                                                                                                                                                                  |
| ------------------------------------ | ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Under the DEK                        | No new secret; same AES-GCM envelope as the DB.                           | DEK is `PBKDF2(PIN, userId)`: a 6-digit PIN is 10^6 guesses, so an attacker with the file brute-forces it offline. A forgotten PIN also makes the backup unreadable. |
| Under a passphrase (client-side KDF) | Independent of the PIN, so it survives PIN loss; strength is user-chosen. | The user must remember or store a second secret.                                                                                                                     |

Recommend the passphrase. A backup that dies with the PIN fails the exact scenario Part B exists for.

- **Envelope** (JSON file `fynfo-backup-YYYY-MM-DD.fynfo`): `{ v: 1, app: 'fynfo', kdf: { alg: 'PBKDF2-SHA256', iter, salt }, cipher: { alg: 'AES-256-GCM', iv }, aad: 'fynfo-backup-v1', ct }`. `ct` seals the existing `ExportData` JSON (`export-data.ts:35` shape, so `export-validation.ts` is reused unchanged on restore). Version is checked first; unknown versions refuse cleanly.
- **KDF:** PBKDF2-HMAC-SHA256, 600000 iterations (matches `V2_ITERATIONS`, OWASP FIPS-path figure, available in WebCrypto with no new dependency per `AGENTS.md` §0.4). Argon2id is OWASP's first choice but needs a WASM dependency, so it is deferred as an open question. Salt: 16 random bytes per file. Iteration count lives in the envelope so it can rise later without breaking old files.
- **Passphrase rules:** minimum 12 characters, strength meter, entered twice. The passphrase is never sent to the server and never logged. All encryption happens in the browser after the existing decrypting reads, so plaintext exists only in memory.
- **Files:** new `src/features/profile/lib/backup-envelope.ts` (pure seal/open), `src/features/profile/hooks/use-export-data.ts` (seal before download, plaintext download removed or gated behind an explicit "unencrypted" confirmation per Q1), `src/features/profile/components/` (passphrase dialog, restore dialog). Pure functions get unit tests; the hook is extended, not rewritten.
- **Coherent read.** 091 part B proposes one STABLE RPC for a snapshot-consistent read (`get_personal_export_ciphertext`). Adopt it as phase A2 only if the owner wants transactional consistency; A1 ships with the current per-domain reads plus counts and a visible "do not edit while exporting" note. See Q4.
- **Restore (091 contract, reconciled):**
  1. Open the envelope in the browser, validate with `export-validation.ts` (counts, ids, shapes).
  2. **Dry-run is the default and writes nothing.** It shows per-domain counts, the date range, duplicates against current data, and the exact rows a restore would add.
  3. Real restore only into an **empty vault** (091 section C): refuse if any domain already has rows. One atomic server action calling a new `restore_personal_data(p_payload jsonb)` RPC that re-encrypts nothing (the client sends rows already encrypted under the live DEK) and inserts in one transaction, all-or-nothing. RLS-scoped, `auth.uid()` ownership, no caller-supplied user id.
  4. Household data is out of scope (K_h and members are not backed up; see Out of scope).
- **Proof of restore:** a test that exports from the 147 local stack synthetic user, wipes, restores, and compares per-domain counts and a checksum of decrypted JSON. Runs only against the local stack, never against production data.
- **Reconciling 091:** 091's receipts table, attempt-binding hash and plaintext-export qualification wording are dropped as over-built for a solo-owner app; its all-or-nothing RPC, empty-vault rule, dry-run-first rule, no-secrets-in-export rule and domain list are kept. If approved, 091 is marked `superseded` by this spec.

### Part B: PIN recovery key (DS2)

**Threat model.**

- Server and Supabase operators, including a full DB dump plus `SESSION_SECRET`, must not be able to unwrap the DEK. They hold only `wrapped_dek` and public parameters. The recovery key never reaches the server.
- A stolen session must not be able to start recovery without the key; attempts are rate limited.
- Losing both PIN and recovery key still orphans data. That is the intended zero-knowledge floor and must be said in the UI.
- Known existing weakness, not worsened here: the 6-digit PIN has about 20 bits of entropy and the server stores a PIN-keyed canary (`vault_check_v2`), so a server that wants to can brute-force the PIN at 600k PBKDF2 per guess. The recovery key is high entropy, so `wrapped_dek` adds no cheaper path to the DEK. A proper fix (random DEK wrapped by a PIN KEK) is a separate, larger amendment (Q7).

**Recovery key format.** 160 random bits (`crypto.getRandomValues`), encoded as Crockford base32 into 32 characters, shown in 8 groups of 4 (`ABCD-EFGH-...`), plus a 2-character check so typos are caught client-side. 160 bits exceeds the 128-bit floor and is still hand-copyable. Crockford drops I, L, O, U, so printed keys are not misread. Never accept the key via URL or query string.

**Wrapping.**

- KEK: `HKDF-SHA256(ikm = recovery key bytes, salt = userId, info = 'fynfo-recovery-v1')`. A high-entropy key needs no slow KDF, so HKDF, not PBKDF2. Avoiding PBKDF2 here also removes a second 600k-iteration wait.
- Wrap: **AES-256-GCM** via WebCrypto, 12-byte random IV, **AAD = `userId || 'fynfo-recovery-v1'`**, over the raw 32-byte DEK. AES-GCM rather than AES-KW because GCM supports AAD (binds the blob to its owner so a blob cannot be replayed onto another account) and matches the repo's existing envelope; KW's IV-free advantage is not needed. Constants stay in `src/lib/crypto-constants.ts` so both sides move together (`AGENTS.md` §2).
- Stored form: `{ v: 1, iv, ct }` as base64 text. Same shape and handling as `wrapKh` (`src/lib/household-key.ts:24`).

**Storage and migration (owner-approved, forward-only).** Proposed `supabase/migrations/2026MMDD0000NN_vault_recovery.sql`: add `recovery_wrapped_dek text`, `recovery_version smallint`, `recovery_created_at timestamptz` to `public.users_profile` (the table already holding `vault_check_v2`, migration `20260527000000_add_vault_v2.sql`). A column rather than a table because there is one blob per user and RLS on `users_profile` already scopes it to `auth.uid()`. Access is via narrow RPCs (`set_recovery_blob`, `get_recovery_blob`), `SECURITY INVOKER`, `auth.uid()`-only, `REVOKE ALL ... FROM PUBLIC, anon, service_role` like `replace_expense_record`. No blob content in logs.

**Flows (all `'use client'` crypto, server stores opaque blobs).**

1. **Create (new vault).** After the PIN is set and the DEK is derived, the client generates the key, wraps the DEK, shows the key once on a "save this" screen with print, copy and a "I stored it" confirmation, then posts the wrapped blob through a server action. Skipping is allowed but nagged (Q3).
2. **Opt-in (existing vault).** Settings, Security: requires an unlocked session (DEK present). Same wrap and one-time display.
3. **Recover.** Login page "Forgot PIN" (session required, re-auth within 10 minutes like the existing reset gate at `route.ts:26`): user enters the key, client re-derives the KEK, fetches `recovery_wrapped_dek` through a rate-limited action, unwraps, and POSTs the DEK to `/api/vault`, which verifies it against `vault_check_v2` exactly as a normal unlock does (so a wrong key just fails GCM). The user is then forced to **set a new PIN**.
4. **PIN reset after recovery.** A new PIN derives a new DEK, so data must be re-encrypted. Reuse the existing client-side rekey path (spec `specs/security/001-pbkdf2-rekey.md`, RPC `rekey_user_data` in `20260527000000_add_vault_v2.sql`) and extend it to re-wrap `K_h` for each household membership and re-wrap `recovery_wrapped_dek` under the new DEK (the recovery key itself is unchanged). Whether `rekey_user_data` covers every current table (household, journal key, planner tables added since) is an investigation task and a blocker; see Q5.
5. **Rotate / revoke.** Settings, Security: "Generate new recovery key" (unlocked session required) wraps the DEK under a new key and overwrites the blob atomically; "Remove recovery key" nulls the columns. Rotation invalidates the old printed key. A PIN reset by recovery rotates nothing unless the owner picks it.

**Rate limiting.** Reuse `consumeRateLimit` (`src/lib/rate-limit.ts`) with a new bucket `vault_recovery:{userId}`: 5 attempts per 15 minutes, hard lockout and a notification email after 10 per day (email wording is Q6). The check happens before the blob is returned; GCM unwrap itself is client-side so the server cannot see a "wrong key" outcome, only fetch counts. Because the server cannot tell wrong guesses apart, the cap limits blob fetches, which is the only thing the server can protect. High entropy, not rate limiting, is the real defence.

**Files (illustrative).** `src/lib/recovery-key.ts` (generate, encode, check, derive KEK, wrap, unwrap; client-only), `src/features/profile/actions/recovery-actions.ts`, `src/features/profile/components/recovery-key-*.tsx`, `src/app/api/vault/route.ts` (no change expected; recovery posts the unwrapped DEK through the existing path), constants additions in `src/lib/crypto-constants.ts`.

## Out of scope

- Household data restore and `K_h` rotation (§5.1a: rotation has its own spec).
- Changing PIN entropy, replacing the PIN-derived DEK with a random DEK, or Argon2id for the PIN. Separate amendment (Q7).
- Emergency contact or social recovery, cloud backup storage, scheduled automatic backups.
- Restoring into a non-empty vault (merge). A dry-run reports differences but never merges.
- Server-side backup storage; the file stays with the user.
- Protected-file edits (`CONSTITUTION.md`, `AGENTS.md`, `.claude/**`).

## Acceptance

- [ ] Governance amendment spec for `§5.1b` approved and merged first (Part B only); migration approved by owner.
- [ ] `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test:ci`, `pnpm build` green
- [ ] Unit: envelope seal/open round trip, wrong passphrase fails, tampered `ct`/`iv`/`aad` fails, unknown version refused, salt and IV differ per file.
- [ ] Unit: recovery key encode/decode round trip, check-char catches single-character typos, wrap/unwrap round trip, wrap with a different `userId` fails (AAD binding), blob under a different key fails.
- [ ] Action tests: `requireUserId()` then `getVaultDekSession()` ordering, cross-user blob read denied, rate limit returns 429 after the cap, opaque error messages (no Postgres text).
- [ ] RPC/RLS test on the 147 local stack: user B cannot read or write user A's `recovery_wrapped_dek`; restore RPC refuses a non-empty vault and is atomic (inject a failing row, expect zero inserted).
- [ ] Local-stack round trip: export, wipe, restore, equal per-domain counts and equal decrypted checksum.
- [ ] Manual: dry-run writes nothing (row counts before and after identical); recovery flow end to end then new PIN then full unlock; old PIN rejected afterwards.
- [ ] Grep proves no recovery key, passphrase or DEK reaches `logger` calls or request bodies except the existing `derivedKey` field on `/api/vault`.
- [ ] Spec hash matches at impl PR time

## Risk & reversibility

- **Blast radius:** Part A touches only the profile feature and one new RPC. Part B adds an at-rest form of the DEK, which is the highest-risk surface in the app. A bug in rekey after recovery could orphan data, which is why Q5 blocks implementation.
- **Reversibility:** Part A reverts with git revert; the RPC can stay unused. Part B columns are additive and nullable; remove by nulling and leaving the columns (forward-only, §6.3). Printed keys in the wild cannot be recalled, so rotation is the revocation tool.
- **Backout plan:** feature-flag the settings entry points (no flag infra exists, so ship Part A and B in separate PRs); if a defect appears, null `recovery_wrapped_dek` for all users in a follow-up migration and hide the UI.

## Open questions for owner

- [x] Q1: Keep a plaintext export option next to the encrypted one? — Owner: Clarence — Recommended: no. Encrypted only, with the passphrase prompt. If you want a readable copy, add an explicit "unencrypted, for spreadsheets" button with a warning later. — Answer: as recommended (Clarence, 2026-12-01)
- [x] Q2: Backup under a passphrase or under the DEK? — Owner: Clarence — Recommended: passphrase (see table); it survives PIN loss. — Answer: as recommended (Clarence, 2026-12-01)
- [x] Q3: Is the recovery key mandatory at vault creation or skippable? — Owner: Clarence — Recommended: strongly prompted but skippable, with a persistent reminder until done. Mandatory would block first use for people who cannot print. — Answer: as recommended (Clarence, 2026-12-01)
- [x] Q4: Add the single-transaction export RPC from 091 (coherent snapshot)? — Owner: Clarence — Recommended: not in A1; revisit if you ever see a torn backup. Solo use makes concurrent edits during export unlikely. — Answer: as recommended (Clarence, 2026-12-01)
- [x] Q5: Authorize investigating whether `rekey_user_data` covers all current tables (household, journal key, planner) and extending it? — Owner: Clarence — Recommended: yes, as a blocking first task; recovery without a safe new-PIN step is not shippable. — Answer: as recommended (Clarence, 2026-12-01)
- [x] Q6: Email notification on recovery attempts or key rotation (needs a mail path)? — Owner: Clarence — Recommended: no for v1; show the event in the Security settings page instead. — Answer: as recommended (Clarence, 2026-12-01)
- [x] Q7: Open a separate governance spec to replace PIN-derived DEK with a random DEK wrapped under a PIN KEK (fixes the 20-bit PIN weakness and makes PIN change cheap)? — Owner: Clarence — Recommended: yes, after this spec; it also makes step 4 trivial, but it is a MAJOR §5.1 change. — Answer: as recommended (Clarence, 2026-12-01)
- [x] Q8: Approve drafting the `§5.1b` amendment and the migration as separate owner-approved steps? — Owner: Clarence — Recommended: yes. Part A can proceed on approval of this spec alone, so ship A first. — Answer: as recommended (Clarence, 2026-12-01)
- [x] Q9: Argon2id (WASM dependency) for backup passphrase KDF instead of PBKDF2-600k? — Owner: Clarence — Recommended: PBKDF2 now (no dependency); revisit with the envelope's `kdf` field. — Answer: as recommended (Clarence, 2026-12-01)
- [x] Q10: Supersede draft 091 on approval? — Owner: Clarence — Recommended: yes, mark 091 `superseded`. — Answer: as recommended (Clarence, 2026-12-01)

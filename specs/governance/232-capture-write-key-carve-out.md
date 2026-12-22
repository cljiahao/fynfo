---
id: '232'
slug: capture-write-key-carve-out
area: governance
status: approved # draft | approved | shipped | superseded
author: Claude Code
created: 2026-12-23
approved: 2026-12-23 # YYYY-MM-DD, set on approval
shipped: # YYYY-MM-DD, set on impl merge
impl_pr: # none expected (governance-only diff)
supersedes:
constitution_satisfies:
  - '§7.1'
  - '§7.2'
  - '§8.2'
  - '§5.2'
  - '§5.4'
constitution_overrides: # HARD rules change by this amendment, not by per-spec override
  - section: '§2.1'
    reason: 'Adds a third sealed-box recipient (per-user capture public key) that may be sealed to outside an unlocked session.'
  - section: '§2.2'
    reason: 'Adds /api/capture, an append-only, write-only machine route.'
  - section: '§2.3'
    reason: 'Adds a fifth scoped exception for a bearer capture key with no user session and no vault.'
  - section: '§5.1'
    reason: 'Adds the §5.1c capture key invariant.'
---

# Spec 232: Capture write key carve-out (§2.1 / §2.2 / §2.3 / §5.1c amendment)

## Problem

An Apple Pay tap today runs a Shortcut that opens Safari on the capture page, and the owner must
enter the vault PIN if the vault is locked. He wants taps saved in the background with no browser and
no PIN. A locked server has no DEK and no user session, so this breaks three HARD rules: §2.1
(payloads are DEK-encrypted; sealing happens only in an unlocked session), §2.2 (route list) and
§2.3 (`requireUserId()` then vault). Spec 233 is the implementation and **must not start before this
spec is approved and merged.**

## Constitution check

- Amends HARD rules §2.1, §2.2, §2.3 and adds HARD §5.1c, per §7.1 and §7.2. Version 7.0.0 to 8.0.0.
- Unchanged: §5.1 (no change to PIN or DEK handling), §5.1a, §5.1b, §5.2 (new tables ship RLS-on),
  §5.4 (no SQL on sealed columns), §3.1 (no new dependency).
- §8.2: the agent drafts only. `CONSTITUTION.md`, `AGENTS.md` and this spec are edited or committed
  only after the owner approves those paths. No approval is recorded yet.

## Solution shape

The carve-out is limited to: **append-only, captures only, never reads, never unlocks.**

### Exact wording changes to `CONSTITUTION.md`

#### Header

- Old: `**Version:** 7.0.0` / New: `**Version:** 8.0.0`
- Old: `**Effective:** 2026-12-02` / New: `**Effective:** <approval date>`

#### §2.1, the "Sealed-box carve-out" paragraph

Old:

> **Sealed-box carve-out:** ciphertext produced by an authenticated sealed-box construction (ephemeral X25519, HKDF-SHA256, AES-256-GCM) counts as zero-knowledge when it is sealed to exactly one of: (a) a caller's X25519 **public** key, registered by the owner for that caller; or (b) the per-user **journal public key**, whose private key is stored only wrapped under the user's DEK (same pattern as `K_h`, §5.1a). The server MUST NEVER hold an opening key: no caller private key, and no unwrapped journal private key outside an unlocked session's process memory. Sealing is performed only inside an unlocked session, never by the `/api/v1/*` surface. Authorized by `specs/governance/203-investment-api-carve-out.md`.

New:

> **Sealed-box carve-out:** ciphertext produced by an authenticated sealed-box construction (ephemeral X25519, HKDF-SHA256, AES-256-GCM) counts as zero-knowledge when it is sealed to exactly one of: (a) a caller's X25519 **public** key, registered by the owner for that caller; (b) the per-user **journal public key**; or (c) the per-user **capture public key**. The private keys for (b) and (c) are stored only wrapped under the user's DEK (same pattern as `K_h`, §5.1a). The server MUST NEVER hold an opening key: no caller private key, and no unwrapped journal or capture private key outside an unlocked session's process memory. Sealing to (a) or (b) is performed only inside an unlocked session, never by the `/api/v1/*` surface. Sealing to (c) MAY also be performed by `/api/capture` (§2.2) on the single capture carried by that request. Authorized by `specs/governance/203-investment-api-carve-out.md` and `specs/governance/232-capture-write-key-carve-out.md`.

#### §2.2, reserved route list

Old:

> `/api/health`, `/api/track` (anonymous operational telemetry — see telemetry carve-out below), and `/api/v1/*` (investment API — see investment API carve-out below).

New:

> `/api/health`, `/api/track` (anonymous operational telemetry — see telemetry carve-out below), `/api/v1/*` (investment API — see investment API carve-out below), and `/api/capture` (expense capture — see capture carve-out below).

#### §2.2, investment API carve-out first sentence

Old:

> **Investment API carve-out:** `/api/v1/*` is the only non-session route family that may mutate, and only for

New:

> **Investment API carve-out:** `/api/v1/*` is a non-session route family that may mutate, only for

#### §2.2, new paragraph after the investment API carve-out

> **Capture carve-out:** `/api/capture` is a non-session route that accepts `POST` only. It may only (a) append one sealed (§2.1) expense capture to the key owner's capture inbox, optionally marked for review, and (b) update its own bookkeeping (key last-used time, rate-limit buckets, expiry pruning of that user's inbox). It never returns stored data, never updates or removes an existing capture except by expiry, never writes any other table, never reads financial data and never accepts, derives or sets a PIN, DEK or vault cookie. It authenticates every request with a capture key (§5.1c) and validates input with Zod under a size cap. Response bodies are opaque: one body for success and one for every failure, so failures differ only by status code. Turning a queued capture into an expense happens only in a server action under §2.3. Authorized by `specs/governance/232-capture-write-key-carve-out.md`.

#### §2.3, new item after item 4

> One scoped write-only device exception (no user session, no vault):
>
> 5. `/api/capture` (the §2.2 capture carve-out) authenticates with a capture key (§5.1c). Its data access is only through `SECURITY DEFINER` RPCs whose `EXECUTE` is granted to `service_role` alone (revoked from `public`, `anon`, `authenticated`). Authentication returns the key id and the capture public key, nothing else about the account. The capture tables grant `authenticated` no write: server actions change them through RPCs of the same kind, after `requireUserId()` and `getVaultDekSession()`. Authorized by `specs/governance/232-capture-write-key-carve-out.md`.

Old: `Outside these four, public actions still don't exist.`
New: `Outside these five, public actions still don't exist.`

#### §5.1, new invariant after §5.1b

> **§5.1c `HARD` Capture key invariant.** A capture key is a random secret of at least 256 bits that only permits appending a capture (§2.2). It is shown once, stored only as a SHA-256 hash, accepted only in a request header (never a URL or query string), never logged, and created, rotated and revoked only from an unlocked session, except that a vault reset or account deletion may destroy it. Revocation is one-way. It MUST NEVER read data, unlock the vault, derive or wrap any key, or be accepted by any other route or action. The matching capture private key is stored only wrapped under the user's DEK.

#### Amendment Log, new row

> | 8.0.0 | <approval date> | §2.1 adds the per-user capture public key as a sealed-box recipient that `/api/capture` may seal to; §2.2 adds `/api/capture`, append-only and write-only; §2.3 fifth exception (bearer capture key, `service_role` SECURITY DEFINER RPCs); new §5.1c capture key invariant. HARD rules changed, so MAJOR. Approved by Clarence in `specs/governance/232-capture-write-key-carve-out.md`. |

### `AGENTS.md`

One bullet added in §2 after the `src/proxy.ts` bullet. `CLAUDE.md` is unchanged.

> - `/api/capture` is a write-only machine route (spec 232): a capture key can append a sealed expense capture and nothing else. `src/proxy.ts` passes it and `/api/v1/*` through without a session; each route guard owns authentication.

### Threat model

- **Server sees plaintext.** `/api/capture` holds merchant and amount in memory while sealing. Server
  actions already do this: `captureExpense` receives plaintext and encrypts it server-side
  (`src/features/expenses/actions/capture-actions.ts:18-55`). The new exposure is that the path is
  reachable without a session, and that the plaintext originates in a Shortcut. A compromised server
  or deployment could record incoming taps, as it can record form input today.
- **Stolen capture key** (phone, iCloud-synced or shared Shortcut): the holder can add fake entries.
  They become expenses at the next unlock and distort totals until removed. The holder can also fill
  the inbox so real taps are rejected until the key is revoked. A fake entry matching a real
  statement amount could make import treat the statement row as already captured. The holder cannot
  read anything, edit or remove anything, or unlock the vault.
- **Signed in, vault locked** (stolen session cookie, unattended signed-in browser): can read the
  capture rows and metadata through the API, as with other ciphertext. The capture RPCs are
  `service_role` only and their server actions require a DEK that opens `vault_check_v2`, so this
  session cannot create, revoke, discard, hold or file while that canary is the owner's. It is not a
  hard barrier: the existing `users_profile` UPDATE policy
  (`supabase/migrations/20260411150000_init.sql:134`) lets the session write the column directly,
  without the reset route's fresh sign-in check. Setting it to null is a vault reset and destroys
  the inbox, keys and keypair. Overwriting it with a canary under the attacker's own DEK does not
  fire the reset trigger and passes the DEK check, so the capture actions open to the attacker. The
  effect is mostly destructive: they cannot open the owner's pending captures, but can discard them,
  revoke the keys, replace the keypair and file junk. The owner's PIN stops unlocking while that
  canary is in place, and if the old canary is put back, the next unlock detects a replaced keypair
  and resets it. The policy gap predates this change and already exposes the vault itself.
- **Database read access:** sees per-user row count, receive timestamps, key created and last-used
  times, and sealed blobs. Spec 233 pads plaintext to a fixed size, so ciphertext length does not
  reveal merchant length. Equal dedupe tags on pending rows reveal that two requests matched. Tags
  cannot be guessed without the capture key.
- **Database write access:** can insert sealed fake entries, or swap the public key so later taps are
  sealed to the attacker. Spec 233 compares the stored public key with the one derived from the
  private key at every unlock and at key creation. The private key is wrapped with its own
  authenticated label and the user id (spec 233), so a ciphertext the app produced for other data,
  such as a filed merchant name holding the attacker's own key, is rejected as a wrapped key. A swap
  still in place is therefore detected; taps sent in between are exposed. A writer who swaps the key back before the next unlock is **not**
  detected, especially if they also remove or re-seal the affected rows.
- **Availability:** unauthenticated flooding is bounded by per-IP limits.

## Out of scope

- Code, migrations, endpoints (spec 233).
- Face ID or passkey unlock; any key that reads data or unlocks the vault.
- Any change to §1, §5.2, §5.4, §3.1 or the `/api/v1` scopes.

## Acceptance

- [ ] `pnpm format:check` green
- [ ] `git diff` of `CONSTITUTION.md` matches the old and new text above and nothing else
- [ ] `git diff` of `AGENTS.md` is the single bullet
- [ ] Owner approves (sets `approved:` and `status: approved`) before spec 233 implementation
- [ ] Spec hash matches at amendment merge time

## Risk & reversibility

- **Blast radius**: first session-less route that writes user data. Worst case is unwanted expense
  entries and rejected taps; no disclosure of stored data by design.
- **Reversibility**: revert the amendment commit and remove spec 233 code. Filed expenses are
  ordinary DEK-encrypted rows and remain.
- **Backout plan**: revoke all capture keys, delete `src/app/api/capture`, revert under a new
  governance spec; dropping tables follows §6.3.

## Open questions

- [x] Q: Accept that the server sees each tap in plaintext while sealing it? — Owner: Clarence — A: Recommended yes; the same server already sees every captured expense in plaintext. (owner approved 2026-12-23)
- [x] Q: Add the §5.1c invariant, or leave the key rules in spec 233 only? — Owner: Clarence — A: Recommended add it, so "never reads, never unlocks" is HARD. (owner approved 2026-12-23)
- [x] Q: Approve editing `CONSTITUTION.md`, `AGENTS.md` and committing this spec? — Owner: Clarence — A: Recommended yes, together with approval of spec 233. (owner approved 2026-12-23)
- [x] Q: The Amendment Log has no 7.0.0 row although the header says 7.0.0. Add it here? — Owner: Clarence — A: No, separate; record it separately so this diff stays limited to the carve-out. (owner approved 2026-12-23)

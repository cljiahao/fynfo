---
id: '211'
slug: recovery-key-amendment
area: governance
status: approved # draft | approved | shipped | superseded
author: Claude Code
created: 2026-12-01
approved: 2026-12-02
shipped:
impl_pr: # none expected (governance-only diff)
supersedes:
constitution_satisfies:
  - '§7.1'
  - '§7.2'
constitution_overrides:
  - section: '§5.1'
    reason: 'A recovery-key-wrapped DEK persisted server-side is a new at-rest form of the DEK. HARD change, so amendment rather than per-spec override.'
---

# Spec 211: Recovery key invariant (§5.1b amendment)

## Problem

Spec `specs/security/209-encrypted-backup-and-pin-recovery.md` Part B lets a user recover from a
forgotten PIN with a client-generated recovery key that wraps the DEK. The wrapped blob is stored
server-side, which §5.1 does not permit as written ("DEK lives only in HttpOnly cookie ... and
process memory"). Per §7.1 and §7.2, HARD rules change by constitutional amendment, so 209 Part B
cannot be approved or implemented until this amendment lands. Owner requested this draft on
2026-12-01. It is a draft only; nothing in `CONSTITUTION.md` changes until the owner approves.

## Constitution check

- Amends HARD rule §5.1 by adding §5.1b, per §7.1 (owner approval; agents cannot self-approve).
- Re-reviewed and left unchanged: §5.1 bullets (PIN never stored, DEK in cookie and memory,
  PBKDF2 with user id as salt), §5.1a (same wrap-at-rest pattern, different wrapping key), §5.2
  (RLS on every column or table the migration touches), §5.4 (blob is opaque, never filtered).
- HARD changes: §5.1b added. SOFT changes: none. Version bump 6.0.0 to 7.0.0 (MAJOR, §7.1 step 3:
  MAJOR for HARD changes).
- §7.1 step 4: `AGENTS.md`/`CLAUDE.md` are protected and NOT edited here; the owner decides on a
  follow-up if their §5.1 summary needs a pointer.
- Per `AGENTS.md` §0.3 and §8 the agent drafts; the owner reviews the diff and approves before
  `CONSTITUTION.md` and this spec are committed together. This PR must not merge before then.

## Proposed constitution text

Insert immediately after §5.1a, before `### §5.2`:

> **§5.1b `HARD` Recovery key invariant.** A client-generated recovery key may wrap the DEK. Only
> the wrapped blob is stored; the recovery key is shown once, never stored or logged server-side,
> and the server MUST NEVER hold an unwrapping key. The wrap is AEAD and binds the Supabase user
> id as associated data, so a blob cannot be replayed onto another account. The blob is readable
> and writable only through `auth.uid()`-scoped RPCs, never by direct table access, and every
> fetch is rate limited. The recovery key is never accepted via URL or query string. Losing both
> the PIN and the recovery key still loses the data; no server-side escrow or override exists.

Header edit: `**Version:** 6.0.0` becomes `**Version:** 7.0.0`, `**Effective:**` set to the
merge date.

## Threat model summary

- A full database dump plus `SESSION_SECRET` yields only the wrapped blob and public parameters;
  without the recovery key it cannot be unwrapped. The recovery key is high entropy (160 bits in
  209), so the blob adds no cheaper path to the DEK than the existing one.
- A stolen session cannot read the blob freely: access is RPC-scoped and rate limited, and
  unwrapping needs the key that only the user holds. The server cannot see wrong guesses (GCM
  runs client-side), so the cap limits fetches, the only thing the server can protect.
- Binding the user id as AAD defeats cross-account blob replay (MDN `SubtleCrypto.wrapKey`: AES-GCM
  supports AAD, AES-KW does not).
- Zero-knowledge floor stays: Bitwarden's emergency access likewise needs a client-held secret
  because the vendor cannot read the key. 1Password's Emergency Kit is the same pattern of an
  offline, user-kept secret.
- Known existing weakness, not worsened: the 6-digit PIN and the PIN-keyed canary
  (`vault_check_v2`). Fixing it is a separate amendment (209 Q7).

## What this does NOT change

- PIN-derived DEK and the PBKDF2 iteration count (§5.1 third bullet).
- The PBKDF2 salt (Supabase user id).
- Cookie handling: `fynfo_vault_dek` stays the only runtime home of the DEK, HttpOnly.
- The server never derives or holds the DEK; `/api/vault` verification is unchanged.

## Migration this enables

Spec 209 Part B adds `recovery_wrapped_dek`, `recovery_version`, `recovery_created_at` to
`public.users_profile` with narrow `SECURITY DEFINER` RPCs. That migration is forward-only (§6.3)
and needs its own owner approval (`AGENTS.md` §0.3). It is not authorized by this spec.

## Out of scope

- Any `src/**`, `supabase/**`, harness, `AGENTS.md` or `CLAUDE.md` change.
- Recovery key format, KDF choice and UI (owned by 209).
- Server-side escrow, social recovery or a PIN-KEK redesign.

## Acceptance

- `CONSTITUTION.md` diff contains only the §5.1b paragraph and the version/effective edit.
- `pnpm exec prettier --check` passes on the changed files.
- Spec 209 is updated to cite the merged §5.1b before its own approval.

## Risk & reversibility

Adding a HARD rule is reversible by a later amendment. The risk is the new at-rest form of the
DEK; it is bounded by the AAD binding, RPC scoping and rate limiting above. Users who skip
recovery keep today's behavior.

## Owner sign-off checklist

- [x] §5.1b wording approved as written (or edited) (Clarence, 2026-12-02, chat: approved #102 as written)
- [x] MAJOR bump to 7.0.0 and effective date accepted
- [x] Constitution and this spec committed together after approval
- [x] `approved:` and status updated in this file
- [ ] Follow-up for 209 Part B migration approval scheduled separately

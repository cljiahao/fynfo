---
id: '219'
slug: collapse-key-history
area: feature
status: approved # draft | approved | shipped | superseded
author: Claude Code
created: 2026-12-13
approved: 2026-12-13 # Clarence, in conversation: "approved, go with your suggestions"
shipped: # YYYY-MM-DD, set on impl merge
impl_pr: # link to impl PR, set on shipped
supersedes:
constitution_satisfies:
  - '§2.4'
  - '§2.5'
  - '§2.6'
  - '§2.7'
  - '§4.1'
constitution_overrides: []
---

# Spec 219: Collapse revoked and expired keys on the API callers page

## Problem

Every signing-key rotation leaves a revoked key on the caller's card, and keys are never
deleted (the history is the audit trail). After a few rotations the Atlas card is a long list
of `Revoked` rows, and the one key that matters — the active one — is pushed below the fold.
The owner asked for the history to be collapsed or moved out of the way.

## Constitution check

- Satisfies: `§2.4` (the page still only composes `CallersManager`), `§2.5` (the card is
  already a client component for its dialogs and mutations; no new `'use client'` boundary),
  `§2.6` / `§2.7` (no new cross-feature import, named exports only), `§4.1` (all gates).
- Overrides: none. No server action, API, schema, migration or encryption change.

## Solution shape

All in `src/features/investment-api/components/callers-list.tsx`:

- Split `caller.keys` into **current** keys (`isKeyActive(key, now)`: not revoked and not
  expired) and **history** (revoked or expired).
- Current keys render exactly as today: the `KeyRow` list with expiry dates, the
  "Expiring soon" warning and the **Revoke key** button.
- History renders under a collapsed-by-default disclosure titled **"Key history (N)"**,
  using the existing `Accordion` in `src/components/ui/accordion.tsx` (no new dependency).
  Opening it shows the same `KeyRow`s as today (ID with copy button, created date,
  `Revoked` / `Expired`), newest first.
- Empty states:
  - No keys at all: "No keys registered." (unchanged).
  - History but no current key, caller active: "No active keys." above the closed history,
    so the owner sees at once that the caller cannot sign.
  - No history: the disclosure is not rendered.
- A revoked caller has no current keys, so all its keys sit in the closed history.
- The two-active-key limit, its hint, and the Add key / sealing key / revoke caller buttons
  are unchanged.
- Open/closed state is local to the card and is not persisted.

Tests (`test/features/investment-api/callers-list.test.tsx`):

- Active keys are visible without interaction; revoked and expired keys are not visible until
  "Key history (N)" is opened, and N counts both.
- Opening the history shows each old key's ID and status, newest first.
- No disclosure when there is no history; "No active keys." when there is history but no
  active key.
- Revoking a current key still opens the confirmation dialog (existing test unchanged).

## Out of scope

- Deleting or purging old keys, server-side or client-side. They stay in the database for
  audit.
- Pagination, search or a separate history page.
- Any change to key lifetime, the active-key limit, scopes or the "Add preset scopes" block.

## Acceptance

- [ ] `pnpm check` green
- [ ] `pnpm test:ci` green; the new tests above pass
- [ ] `pnpm build` green
- [ ] Manual: the Atlas card shows only the active key; "Key history (4)" opens to the four
      revoked keys with working copy buttons
- [ ] Spec hash matches at impl PR time

## Risk & reversibility

- **Blast radius**: display of the API callers page only. No data, auth or API behaviour
  changes.
- **Reversibility**: single `git revert`.
- **Backout plan**: revert the impl PR.

## Open questions

- [x] Q1: Title the section "Key history (N)" (covers revoked and expired) or "Revoked keys
      (N)"? — Owner: Clarence — A: "Key history (N)".
- [x] Q2: Expired-but-not-revoked keys go into the history too, since they can no longer sign?
      — Owner: Clarence — A: yes.
- [x] Q3: History always starts closed, even when there is no active key? — Owner: Clarence —
      A: yes, with "No active keys." shown above it.

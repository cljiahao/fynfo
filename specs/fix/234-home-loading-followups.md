---
id: 234
slug: home-loading-followups
area: fix
status: shipped
author: Claude (Sonnet 5.6)
created: 2026-12-23
approved: 2026-12-23
shipped: 2026-12-23
impl_pr: direct to main, dfcd8ad
supersedes:
constitution_satisfies:
  - '§2.1'
  - '§2.4'
  - '§2.5'
  - '§2.7'
  - '§4.1'
  - '§4.2'
  - '§5.1'
constitution_overrides:
---

# Spec 234: Home loading follow-ups

> Drafted as spec 232 and renumbered to 234 because 232 was already taken on `main`.

## Problem

A read-only confirmation sweep (2026-12-23) of the Home loading and unlock work (specs 225, 226, 229, 230 on `main` at `f93aa5f`) found five leftovers: the route skeleton no longer matches Home, a client lock can be undone by the reveal timeout, the live Home placeholder is untested, one comment is stale, and four shipped specs have no acceptance bookkeeping.

## Findings

All five are confirmed by code reading. None was reproduced in a browser.

### F1. `loading.tsx` shows the pre-228 layout (medium)

- `src/app/dashboard/(overview)/loading.tsx:27-28` renders `h-48` and `h-24` `rounded-xl` blocks (old freedom card and review card).
- Home renders one `h-12` freedom placeholder (`dashboard-overview.tsx:142-149`) then one summary line (`:151-153`), and no review card (`886acef`, `f205ff4`).
- Spec 225's manual acceptance says `loading.tsx` matches the loaded layout.
- Header, found in the same comparison: `loading.tsx:6` uses `flex-between` (one row at every width), while `PageHeader` (`src/components/widgets/page-header.tsx`) stacks the action under the title below `sm`. At 375px the loaded header is taller than the skeleton, so the content moves down. Smaller differences: title `h-9` against `h-8` below `sm`, description gap `mt-2` against `mt-1`, action `h-10` against the default button's `h-9`.
- The "At a glance" heading and grid (`loading.tsx:14-25`) match `latest-records.tsx:262-270` and `glance-skeleton.tsx`. The onboarding checklist has no reserved space by decision (225 Q2).

### F2. The reveal timeout can undo a client lock (low)

- `vault-lock-context.tsx:63-65`: `unlock()` checks `invalidatedRef` only. The payload effect (`:78-84`) also checks `lockedByClientRef`.
- `vault-unlock-flow.tsx:120-143`: `revealWhenReady` calls `onUnlocked` after `DATA_WAIT_TIMEOUT_MS` (6s, `:32`) whatever happened meanwhile. `VaultGate` passes `unlock` as `onUnlocked`.
- The unlock screen has its own "Log out" button (`vault-unlock-flow.tsx:420`). `useSignOut` calls `lock()` first, then `/api/vault/lock` with a 10s timeout, then `auth.signOut()` (`use-sign-out.ts:19-29`).
- So "Log out" pressed during "Loading your dashboard…" with a slow or failed sign-out opens the dashboard at 6s. If the cookie was cleared, reads fail. If `/api/vault/lock` itself failed, the dashboard works although the toast says the vault is locked.
- Sign-out is the only route: the idle watcher is disarmed while locked (`use-idle-lock.ts`), and identity invalidation is already covered by `invalidatedRef`.

Related, same class, found while verifying (see Q2): `lock()` pressed **before** the reveal starts (during "Unlocking your vault…") is erased, because `revealWhenReady` calls `beginUnlock()` (`:123`) after the PIN is verified. The F2 fix alone does not cover it.

### F3. The live Home placeholder is untested (low)

- `test/features/overview/home-skeletons.test.tsx:15-20` tests `FreedomCardSkeleton`, used only by `src/app/dashboard/plan/plan-view.tsx:32`.
- No test asserts the inline "Loading financial freedom" status of `DashboardOverview`. The error card is covered (`test/features/assets/overview-workflows.test.tsx` around `:260`), the replacement of the placeholder is not.

### F4. Stale comment (low)

`src/features/assets/components/freedom-card-skeleton.tsx:4-5` refers to "the review card below", which no longer exists.

### F5. Shipped specs have no acceptance bookkeeping (low)

Specs 225, 226, 229 and 230 are `status: shipped` with every acceptance box unchecked (225 also has Q4 open).

## Constitution check

- Satisfies: `§2.1` and `§5.1` (F2 only tightens when the unlocked tree may mount; PIN, DEK derivation, cookie and ciphertext handling are unchanged), `§2.4`, `§2.5` (no new `'use client'`), `§2.7` (`loading.tsx` keeps the default export Next.js requires), `§4.1`, `§4.2` (regression tests that fail on `main`).
- Overrides: none.

`vault-lock-context.tsx` and `vault-unlock-flow.tsx` are the files spec 230 last changed. Its contract stays: the reveal waits for a fresh payload stamp or the 6s fallback, and a payload after a client lock is ignored. This spec extends the second rule to the fallback.

## Solution shape

### F1

`src/app/dashboard/(overview)/loading.tsx`:

- Replace the two blocks with one `h-12 w-full rounded-xl` skeleton.
- Give the header skeleton the `PageHeader` layout classes, a title of `h-8 sm:h-9`, `mt-1`, and an `h-9` action.
- The loaded summary line can wrap to more than one row at 375px. It is the last block on the page, so keep `h-12` to match Home's own placeholder.

### F2

- `unlock()` returns early when `invalidatedRef.current` or `lockedByClientRef.current`.
- `revealWhenReady` resets `loadingData` in its `finally`, so a later PIN submit on the same screen does not start with "Loading your dashboard…". The screen is not stuck after the fix: the status text and form follow `isSubmitting`.
- Callers checked: `unlock` is used by `VaultGate` (the flow's `onUnlocked`) and the provider's payload effect, which already guards. Both PIN paths (verify and 409 migration) go through `revealWhenReady`, which calls `beginUnlock()` first, so a normal unlock still opens. Tests that call `unlock()` directly do not call `lock()` before it.
- The pre-reveal window (Q2), recommended: `beginUnlock()` returns a check for "has `lock()` been called since this attempt started"; `onSubmit` takes it before deriving, and skips the reveal when it is true. Do not just move `beginUnlock()` to the start of `onSubmit`: a rejected PIN would then leave the client-lock guard cleared.

### F3

Add to `test/features/assets/overview-workflows.test.tsx`, which already renders `DashboardOverview`: with a planner input held pending, the status "Loading financial freedom" is present; after it resolves, the status is gone and the summary line ("Open your plan") is shown; after a failed read, the status is gone and "Freedom projection unavailable" is shown. Keep the `FreedomCardSkeleton` test, since Plan still uses it.

### F4

Reword to: reserves the collapsed `FreedomCard` footprint on the Plan page while the projection loads.

### F5: proposed bookkeeping edits

Only checkboxes and a short dated note under each acceptance list; approved text stays as written. Evidence: CI `success` on `f93aa5f` (`pnpm check`, `pnpm test:ci`, `pnpm build`), tests on `main`, and the owner-side prod probe of 2026-12-23 (prod `f93aa5f`, Chrome visible):

| Path (t = PIN POST) | Home visible | Publisher first action | Client refetch of the 5 keys | Summary publishes | Last action end |
| ------------------- | ------------ | ---------------------- | ---------------------------- | ----------------- | --------------- |
| Lock then reload    | 4.31s        | Home + 0.37s           | none                         | 1                 | 6.68s           |
| Idle re-lock        | 2.13s        | Home + 0.33s           | none                         | 1                 | 4.35s           |

The "last server-action POST at or before 4.0s" criteria in 226, 229 and 230 are **not met** (reload path Home alone is 4.1-4.3s). Leave them unticked and note: "not met; spec 231 proposes replacing the target with 'publisher starts within 0.5s of Home visible'". Spec 231 has shipped (impl 941e316), so the note follows its approved wording.

| Spec | Tick                                                                                                                                                                             | Leave unticked, with note                                                                                                                                                                                                                                                        |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 225  | gates; prefetch test (`dashboard-prefetch.test.tsx:44,135`); unlock refresh test (`vault-unlock-flow.test.tsx:169,262,346`)                                                      | skeleton test: tick once F3 lands, noting 228 replaced the card with the summary line. Owner-pending: before/after timings (no "before" baseline exists), 375px/desktop layout shift, household member / locked / none checks, spec hash, Q4                                     |
| 226  | reveal test (`vault-unlock-flow.test.tsx:169,245,262`); publisher gate test (`timeline-summary-publisher.test.tsx`); once-per-unlock tests (`publish-on-unlock.test.tsx`); gates | prod recapture: 4.0s not met (no refetch and one summary publish confirmed; views count not reported; layout shift owner-pending). "No non-Home read before Home text": only the publisher's timing was reported. Spec hash                                                      |
| 229  | gates; mechanism test (`page-hydration.test.tsx:38,51`); fallback and off-Home tests (`timeline-summary-publisher.test.tsx`); summary once per unlock (probe)                    | both prod capture items: no refetch confirmed, 4.0s not met. "Reveal does not wait for the 6s fallback": not reported separately. Spec hash                                                                                                                                      |
| 230  | gates                                                                                                                                                                            | T1-T4: tests exist, but "T1 and T3 failing before the fix" was not verified. Idle recapture: no refetch confirmed; 4.0s not met; Home 2.13s is within 2.36s, PIN-screen time not reported. Summary once confirmed, views count not reported. Sign-out regression (F2). Spec hash |

The implementer re-checks each cited test before ticking.

## Files

- `src/app/dashboard/(overview)/loading.tsx`
- `src/features/auth/components/vault-lock-context.tsx`
- `src/features/auth/components/vault-unlock-flow.tsx`
- `src/features/assets/components/freedom-card-skeleton.tsx` (comment)
- `test/features/auth/vault-lock-provider-flip.test.tsx`, `test/features/auth/vault-unlock-flow.test.tsx`
- `test/features/assets/overview-workflows.test.tsx`
- `specs/fix/225-home-loading.md`, `226-unlock-refetch-serialization.md`, `229-unlock-hydration-refetch.md`, `230-idle-relock-refetch.md` (bookkeeping)

No migration, no dependency, no encryption change. Vault unlock flow touched (F2).

## Tests

- T1 (provider): `lock()` then `unlock()` stays locked; `lock()`, `beginUnlock()`, `unlock()` opens. First half fails on `main`.
- T2 (flow with `VaultGate` or an equivalent that renders the provider's `locked`): submit a PIN, call `lock()` during the reveal, advance past 6s with no payload; still locked. Assert the provider state, not only the `onUnlocked` mock, which is still called. Fails on `main`.
- T3 (if Q2 is yes): `lock()` while `/api/vault` is pending; no reveal after the response. Fails on `main`.
- T4: existing normal-unlock, migration, timeout and idle re-lock tests stay green.
- T5: the F3 cases.

## Out of scope

- The publisher hold and its fallback (spec 231, `timeline-summary-publisher.tsx`).
- The unexplained second RSC fetch, accepted by the owner (229 Q3).
- Home's reload-path latency and the 4.0s target.
- The dividend auto-scan that still starts after a superseded reveal (`vault-unlock-flow.tsx:176,190`), unless Q2's check covers it at no extra cost.
- A server-side answer to a sign-out racing `/api/vault` (the response can set the cookie after the lock request cleared it).

## Acceptance

- [x] `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test:ci`, `pnpm build` green
- [x] T1-T5 added or kept as above; the new regression tests fail on `main`
- [x] `loading.tsx` has one `h-12` block after the glance grid and the `PageHeader` layout
- [x] Specs 225, 226, 229, 230 carry the bookkeeping in F5
- [x] Manual (owner): no visible jump from route skeleton to Home at 375px and desktop
- [ ] Spec hash matches at impl PR time

Prod recapture, 2026-12-23 and 2026-12-24 (`834c8de`, desktop; record in spec 231): layout shift 0.0016 to 0.0027. Manual item, 2026-12-24: the owner was asked "Does Home stay still while loading on your phone and PC?" (prod) and answered "Yes, both steady". That was a by-eye check on his phone and PC only. No 375px measurement was made and the phone's width is not known, so no layout shift figure is claimed for 375px.

Implementation notes, 2026-12-23:

- The check for a lock since the attempt started is `watchForLock()`, a separate provider function, because `beginUnlock()` clears the client-lock guard and must run only after the PIN is accepted.
- The check also runs before each `/api/vault` POST (verify and 409 migration), so a lock during derivation sends none; a POST sets the DEK cookie. A request already in flight stays out of scope.
- `test/features/overview/overview-read-provider.test.tsx` also changed: its harness called `unlock()` after `lock()`, so it now calls `beginUnlock()` first.

## Risk & reversibility

- **Blast radius**: the unlock gate (a wrong guard would keep a valid unlock on the PIN screen), the Home route skeleton.
- **Reversibility**: single `git revert`; no data or schema change.
- **Backout plan**: revert the implementation commit.
- Editing shipped specs changes their content hash; the edits are bookkeeping and do not alter approved requirements.

## Implementation

One slice (small, one PR or commit), landing after spec 231 so the spec notes can cite its approved wording and the two changes are not in flight together.

## Open questions

- [x] Q1: For F2, is a unit test enough, or do you want a prod check (throttle `/api/vault/lock`, press "Log out" during loading)? Suggested: unit test is enough; the path needs a slow or failed sign-out. — Owner: Clarence — A: Unit test is enough. (owner, 2026-12-23)
- [x] Q2: Also close the pre-reveal window (lock during "Unlocking your vault…")? Suggested: yes, same files and same class of bug. — Owner: Clarence — A: Yes, also close the pre-reveal window. (owner, 2026-12-23)
- [x] Q3: OK to edit the four shipped specs for F5 as tabled? — Owner: Clarence — A: Yes, edit the four shipped specs as tabled. (owner, 2026-12-23)

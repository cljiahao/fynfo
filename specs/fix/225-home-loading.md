---
id: 225
slug: home-loading
area: fix
status: shipped
author: Claude (Sonnet 5.5)
created: 2026-12-20
approved: 2026-12-20
shipped: 2026-12-21
impl_pr: 'direct to main, 3e92f54'
supersedes:
constitution_satisfies:
  - '§2.1'
  - '§2.4'
  - '§2.5'
  - '§2.6'
  - '§2.7'
  - '§4.1'
  - '§4.2'
  - '§5.1'
constitution_overrides:
---

# Spec 225: Faster, steadier Home loading

## Problem

Two things make Home (`/dashboard`) feel slow:

1. After PIN unlock, Home mounts with an empty query cache and fetches every read client-side. The owner sees "Loading salary..." and "Loading expenses..." text on production before any figure appears.
2. Even on a normal visit with the vault already unlocked, the freedom card is late: its household-plan read is the one Home read that is not server-prefetched, so the card waits for an extra client round trip after the page has painted. Loading states are plain text lines, so the page also shifts as cards appear.

## Constitution check

- Satisfies: `§2.1` and `§5.1` (all prefetched reads are the existing server actions, decrypted in-process on the server from the HttpOnly cookies; nothing new is sent to Supabase or the browser in the clear), `§2.4` (prefetch stays in the feature component `OverviewPrefetch`, not in the page), `§2.5` (skeletons are Server-Component-compatible presentational components; the only `'use client'` touched is the already-client `VaultUnlockFlow`), `§2.6` / `§2.7` (barrel exports, named exports), `§4.1`, `§4.2`.
- Overrides: none. No `HARD` rule is touched. No new dependency, no migration, no server action added or changed.

## Investigation findings

All numbers below are static (traced from code). Live timing was not possible in this session: it needs a signed-in session with an unlocked vault, and the PIN must never be typed by an agent. Marked "owner prod measurement pending" where a number is needed.

### Home queries

| Query (hook, key)                                                | Prefetched by `OverviewPrefetch`? | While pending Home renders                                           |
| ---------------------------------------------------------------- | --------------------------------- | -------------------------------------------------------------------- |
| `useSnapshots` (`SNAPSHOTS_KEY`)                                 | yes                               | "Loading assets..." text in At a glance; also gates the freedom card |
| `useSalaryRecords` (`SALARY_KEY`)                                | yes                               | "Loading salary..." text; gates card and checklist                   |
| `useExpenses` (`EXPENSE_KEY`)                                    | yes                               | "Loading expenses..." text; gates card and checklist                 |
| `usePlannerSettings` (`PLANNER_KEY`)                             | yes                               | nothing visible; gates the freedom card                              |
| `useHouseholdPlan` (`[...PLANNER_COMMITMENT_KEY, 'plan-input']`) | **no**                            | nothing visible; freedom card absent until it settles (spec 224 Q1)  |
| `useExpensesOverride`                                            | n/a (localStorage)                | n/a                                                                  |

`ReviewMonthCard` and `HomeAddMenu` use no query on first paint. Layout also mounts `TimelineSummaryPublisher` (not part of Home's visible loading).

Client reads on Home go through `OverviewReadProvider`, which batches snapshots, salary, planner and expenses into one `getOverviewReads` server action per microtask cohort (`read-cohorts.ts`, `overview-actions.ts`); the server runs those reads in parallel. `useHouseholdPlan` is a separate action, `getHouseholdPlanInput`: `getHousehold()` (membership read, then roster read, then K_h cookie check), then `getGoals`, `getSpendingBudgets`, `getPlannerSplit` in parallel. Next.js dispatches client-invoked server actions one at a time, so on the client the household action starts only after the batched read has returned (to be confirmed in the owner's Network tab).

Global query defaults: `staleTime` 5 minutes (`src/components/layout/providers.tsx`), so hydrated data is not refetched on mount.

### Can the household plan be server-prefetched? Yes

`getHouseholdPlanInput` is a server action that already decrypts in-process with the vault DEK and the household key cookie `fynfo_household_kh` (`§2.1`, `§5.1a`); it does not hand ciphertext to the browser for client decryption. Calling the same function from `OverviewPrefetch` is the same trust boundary as the four reads already prefetched: it runs only in the server process, only after the cookie checks. It reads cookies and writes only to Supabase (`seedOwnDisplayName`), never to cookies, so it is safe in a Server Component render. A locked household returns `state: 'locked'` with no decryption, and a failed read leaves the query unhydrated so the client can retry (same as the other four). The client `useHouseholdPlan` has `retry: false` and is unchanged.

### Scenario A: normal visit, vault unlocked (static waterfall)

1. Navigation: RSC request. `DashboardLayout` runs `requireUserId()` + `getVaultDekSession()`. `loading.tsx` streams.
2. `OverviewPrefetch` awaits four reads in parallel (snapshots, salary, planner, expenses). Time is the slowest of the four.
3. HTML/RSC arrives, hydrates. Four queries are fresh (5 min staleTime): no client fetch for them.
4. `useHouseholdPlan` mounts with an empty cache: client action POST, serial inside it (`getHousehold` two reads, then three reads). Until it settles the freedom card does not render and the ReviewMonthCard sits where the card will later push it down.

Cost of A beyond the RSC: one client round trip plus a four-read chain, all after first paint. Owner prod measurement pending: Network panel, reload Home, record the `getHouseholdPlanInput` POST start time (relative to document response end) and duration.

### Scenario B: right after PIN unlock (static waterfall)

1. The page was server-rendered while the vault was locked. `OverviewPrefetch` ran with no DEK, every read failed, nothing was hydrated; `VaultGate` shows `VaultUnlockFlow` and the Home subtree is not mounted.
2. PIN derivation (client PBKDF2), then `POST /api/vault` (canary verify, rate-limited, sets cookie).
3. `revealWhenReady` calls `invalidateQueries()` raced against `DATA_WAIT_TIMEOUT_MS` (6000 ms). With Home unmounted there are no active observers for Home's keys, so this only marks them stale and resolves almost immediately; it does not warm anything.
4. `onUnlocked` mounts Home with an empty cache. The batched `getOverviewReads` action fires (one round trip, four parallel reads), and only after it returns does the `getHouseholdPlanInput` action fire (serial). Meanwhile "Loading salary..." / "Loading expenses..." / "Loading assets..." show, then values appear, then the freedom card appears last.

Visible wait after unlock is therefore roughly: one action round trip (batched reads) plus one more round trip and read chain (household) before the card. Owner prod measurement pending: Network panel, enter PIN, record from the `/api/vault` response to (a) the `getOverviewReads` POST finishing and (b) the `getHouseholdPlanInput` POST finishing; and time to the freedom card visible.

### What the owner should capture (DevTools, Preset "Slow 4G" off, cache disabled off)

- Reload Home with the vault unlocked: document request duration, any server action POST (expect one: `getHouseholdPlanInput`), time to freedom card.
- Lock, unlock, land on Home: `/api/vault` duration, then every POST after it (name, start, duration), time until "Loading..." text disappears and until the freedom card renders.
- Screenshot or note any layout jump (checklist, freedom card, ReviewMonthCard moving).

## Options, ranked

### Option 1: add the household plan to `OverviewPrefetch` (recommended)

- Change: add a fifth `prefetchQuery` for `[...PLANNER_COMMITMENT_KEY, 'plan-input']` with `getHouseholdPlanInput`, exporting the key and fn through the `@/features/household` barrel (key already exported; add `getHouseholdPlanInput` if absent).
- Expected gain: scenario A removes the post-paint household round trip entirely, so the freedom card is in the first paint with the rest. In B (combined with Option 2b) the same.
- Cost: prefetch time becomes max(four reads, household chain). The household chain (two serial membership reads, then three parallel reads) can be the slowest, so TTFB of the RSC may grow by the difference. For accounts with no household it is two cheap reads. Net should still be a gain because it replaces a full client round trip, but this is unmeasured; the acceptance check records it.
- Risk: low. Same boundary as existing prefetch; failure leaves the query unhydrated.
- Files: `src/features/overview/components/overview-prefetch.tsx`, `src/features/household/index.ts` (barrel), test.
- Variant 1b (not recommended now): do not await the household prefetch and stream it as a pending promise in the dehydrated state. Keeps TTFB flat but depends on promise dehydration behaviour in React Query 5.97 with `HydrationBoundary`, and adds failure-path complexity. Revisit only if the measurement shows household is the slowest prefetch.

### Option 2: after unlock

- 2a. `router.refresh()` after the vault verify succeeds, and wait for it before mounting Home. Re-runs the server prefetch (now with the DEK cookie), so `HydrationBoundary` supplies the five reads and Home mounts with data. Expected gain: removes both client round trips after unlock and the "Loading..." text; the user waits behind the existing "loading your data" state instead. Risk: medium. The refresh re-renders the layout and page; `VaultLockProvider` takes `initiallyUnlocked` only as initial state, so provider state is retained; must wait for the transition to finish (`useTransition` pending flag) and keep the 6000 ms timeout fallback so a slow refresh still reveals Home. Hydration only replaces cached entries that are older than the dehydrated ones, so it is safe over a cache holding stale entries.
- 2b. Start Home reads in parallel with the vault verify. Not possible: every read needs the DEK cookie that `/api/vault` sets, and a read before it fails. Rejected.
- 2c. Narrower invalidation (invalidate only Home keys, or `refetchQueries`). Does not help: the problem is that no observer exists to refetch while Home is unmounted, so it still ends in mount-time fetching. Calling the actions directly to prefill the cache during `loadingData` would work, but would issue five separate server actions, which Next runs serially: slower than the single batched read. Rejected.
- Recommended: 2a. Files: `src/features/auth/components/vault-unlock-flow.tsx` (client component already; `useRouter` from `next/navigation`), test update in its existing tests.

### Option 3: skeletons that match the final layout

- Replace "Loading X..." text in `LatestRecords` (`latest-records.tsx` ~line 250) with a skeleton the same height as `GlanceFigure` content (label line, figure line, detail line), keeping `role="status"` and the `Loading <source>` aria-label so assistive tech and the existing tests' queries still work.
- While `plannerValues === null` and no error, reserve space for the freedom card with a skeleton of the card's height, so `ReviewMonthCard` does not jump when the card appears (the card is a Server-Component-compatible presentational skeleton; no `'use client'` added).
- Reserve the onboarding checklist slot only while the three reads are pending and the account has no data? Decision for the owner (Q2); proposal is not to reserve it, since it is absent for any established account and a reserved gap would otherwise flash.
- Update `src/app/dashboard/(overview)/loading.tsx`: it still shows the pre-222 layout (four stat cards, two 400px chart blocks); make it match the current Home (header, three At a glance columns, freedom card, review card).
- Expected gain: perceived, not absolute. No layout shift between loading and loaded. Risk: low; the freedom-card skeleton height must be measured against `FreedomCard` at impl time and can drift when the card changes.
- Files: `latest-records.tsx`, a new skeleton component under `src/features/overview/components/` (and one in `src/features/assets/components/` for the freedom card, exported through the barrel), `dashboard-overview.tsx`, `loading.tsx`, tests (`test/features/overview/latest-records.test.tsx`, `test/features/assets/overview-workflows.test.tsx`, `test/components/expenses-skeleton.test.tsx` if they key on the text).

### Recommended set

Options 1 + 2a + 3. Option 1 fixes scenario A by itself, Option 2a fixes scenario B by reusing Option 1's prefetch, Option 3 covers the remaining waits (slow network, prefetch failure) without layout jumps. If the after-measurement shows Option 1 lengthens the RSC more than it saves, fall back to variant 1b.

## Solution shape

- `overview-prefetch.tsx`: add the household plan prefetch to the existing `Promise.all`.
- `@/features/household` barrel: export `getHouseholdPlanInput` if not already public.
- `vault-unlock-flow.tsx`: `revealWhenReady` calls `router.refresh()` inside a transition and awaits its completion, raced against the existing `DATA_WAIT_TIMEOUT_MS`, then `onUnlocked`; the unlock path no longer relies on `invalidateQueries()` for Home's keys (keep invalidation for anything already observed, e.g. vault status).
- Skeleton components and `loading.tsx` as in Option 3.
- Encryption-touching paths: none new. `getHouseholdPlanInput` is reused as is.

## Out of scope

- Changing `usePlannerValues` waiting behaviour (spec 224 Q1 stays: the card waits for the household plan to settle).
- Changing cache `staleTime`, the read-cohort batching, or any other page.
- K_h rotation, household data model, migrations, new dependencies.
- Streaming (variant 1b) unless measurement requires it.

## Acceptance

- [x] `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test:ci`, `pnpm build` green
- [x] Test: `OverviewPrefetch` hydrates the household plan key with the five keys, and a failed household read leaves only that key unhydrated
- [x] Test: `VaultUnlockFlow` calls `router.refresh()` after a successful verify and mounts only after it completes or the timeout elapses; the failed-PIN path does not refresh
- [x] Test: Home loading states render skeletons with role `status` and the `Loading <source>` label; the freedom-card placeholder is shown while values are null and no read has failed, and replaced (not stacked) by the card or the error card
- [ ] Before/after timings recorded in this spec by the owner or a measuring agent, with an unlocked vault: scenario A (reload Home) document duration, number of client server-action POSTs after paint (expect 1 before, 0 after), time to freedom card; scenario B (unlock to Home) time from `/api/vault` response to freedom card and to the last "Loading" placeholder gone (expect two serial POSTs before, none after)
- [ ] Manual: no visible layout shift between loading and loaded Home at 375px and desktop; `loading.tsx` matches the loaded layout; no regression with a household member account, a locked household, and no household
- [ ] Spec hash matches at impl time

Acceptance bookkeeping, 2026-12-23 (spec 234). Gates: CI succeeded on `f93aa5f` (format, lint, typecheck, tests, build). Spec 228 replaced the Home freedom card with a summary line, so the Home loading test covers the placeholder being replaced by that line or by the error card.

Unticked: before/after timings (no "before" baseline exists; scenario A was not measured); 375px layout (not measured; the owner's by-eye check on his phone and PC was "Yes, both steady", 2026-12-24), `loading.tsx` against the loaded layout on prod, and the household member, locked and no-household checks (owner-pending); the spec hash was not verified. Q4 stays open.

Prod recapture, 2026-12-23 and 2026-12-24 (`834c8de`, desktop; record in spec 231): scenario B "after" only, from the PIN POST: Home shown at 2.33s to 3.25s, no client overview or household-plan read, freedom card placeholder never seen, layout shift 0.0016 to 0.0027.

## Risk & reversibility

- **Blast radius**: Home first paint, the unlock flow (a regression could leave a user on the unlock screen until the 6000 ms timeout), loading skeletons.
- **Reversibility**: single `git revert` of the impl commit; no data, schema or storage changes.
- **Backout plan**: revert the impl commit. The three options are independent commits, so any one can be reverted alone.

## Open questions

- [x] Q1: Approve the recommended set (1 + 2a + 3), or only some of it? — Owner: Clarence — A: approved full set 1+2a+3 (owner, 2026-12-20).
- [x] Q2: Reserve space for the onboarding checklist while loading? — A: follow the proposal, no reserved space.
- [x] Q3: Prod baseline before impl? — A: none taken; before/after prod timings are owner-pending after landing.
- [ ] Q4: Accept slower RSC or switch to variant 1b? — A: unresolved; ship Option 1 as specified (awaited prefetch); variant 1b only if later measurement shows a regression (owner call).

## Follow-up (2026-12-21)

Prod capture timed from the PIN POST: `/api/vault` 0-0.87s; `autoScanDividends` server action 0.87-1.90s; the `router.refresh` RSC request started at exactly 1.90s and ran to 4.57s. Next serializes server actions and `router.refresh` in one router action queue, so the auto-scan started just before the reveal delayed the refresh by about 1s on every unlock.

Change (owner request "Move auto-scan"): `VaultUnlockFlow` now starts `runDividendAutoScan` after `revealWhenReady()` resolves, so the refresh and `onUnlocked` finish first. The scan only uses `userId` and `queryClient`, so it is safe after the flow unmounts.

Still unexplained: about 19 serial server actions fire after Home mounts (4.4-8.7s in the capture); their source is unidentified.

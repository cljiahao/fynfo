---
id: 226
slug: unlock-refetch-serialization
area: fix
status: shipped
author: Claude (Sonnet 5.5)
created: 2026-12-21
approved: 2026-12-21
shipped: 2026-12-21
impl_pr: 'direct to main, d6ffa0d'
supersedes:
constitution_satisfies:
  - '§2.1'
  - '§2.3'
  - '§2.4'
  - '§2.7'
  - '§4.1'
  - '§5.1'
constitution_overrides:
---

# Spec 226: Stop the post-unlock refetch pile-up

## Problem

After PIN unlock, Home paints at about 3.2s (spec 225), but the page then sits behind a long tail of client-side refetches, some of them duplicates (the investment-API publish actions run up to four times per unlock). A prod capture on 2026-12-21 (owner Chrome, t=0 at `POST /api/vault`) shows 17 server-action POSTs to `/dashboard` running strictly one after another from 2.74s to 7.00s, 150-250ms each, never overlapping. Some of them re-read data the server already prefetched and hydrated (expenses, salary, household plan), so that work is wasted. The user-visible cost is a Home that keeps updating, and every other cold dashboard page load fans out the same way, for about 4 seconds after unlock.

### Before (prod, 2026-12-21, t=0 at `POST /api/vault`)

| Event                                            | Time (s)    |
| ------------------------------------------------ | ----------- |
| `POST /api/vault`                                | 0 - 0.72    |
| `GET /api/vault`                                 | 0.73 - 1.07 |
| `router.refresh` RSC `/dashboard`                | 0.73 - 3.20 |
| PIN screen gone                                  | 1.84        |
| `autoScanDividends` POST                         | 1.86 - 2.71 |
| Link prefetches of `/`, spending, wealth, income | 1.86        |
| Home ("At a glance") shown                       | 3.22        |
| Skeletons visible                                | 3.22 - 3.29 |
| 17 serial `POST /dashboard` (server actions)     | 2.74 - 7.00 |

React Query `dataUpdatedAt` (ms from t=0): `snapshots` 2846, planner-settings 3302 (likely server-hydrated), `expenses` 4171, `salary` 4331, `["household-planner-commitment","plan-input"]` 4478, equity-trades 4660, `["exchange-rate","USD","SGD"]` 4781, `profile` 4920, equity-dividends 5142, `["tax-reliefs",2026]` 5297, `household` 5463, `stock-prices` 5940, plus 3 more POSTs to 7.00s that are not yet identified.

## Constitution check

- Satisfies: `§2.1` and `§5.1` (no new plaintext path; reads stay server-side decrypt with the HttpOnly DEK cookie), `§2.3` (every read still goes through `requireUserId()` then `getVaultDekSession()`; nothing is added or loosened), `§2.4` (any prefetch change stays in the feature component `OverviewPrefetch`, not the page), `§2.7`, `§4.1` (all five gates before review).
- Overrides: none for the recommended option (R1 + R2 + R3 below). Option C would need a `§3.3` `SOFT` override and a `§2.2` reading check (see Options); it is not recommended.
- No `HARD` rule is touched. No new dependency, migration or server action.

## Investigation findings

Read-only sweep of code plus two owner prod captures. An agent never types the PIN. Next client-action serialization is cited from docs only (the `node_modules/next/dist` path is deny-listed in this environment).

### F1. Why the reads are serial

Next.js documents it: "Server Functions are designed for server-side mutations. The client dispatches and awaits them one at a time. See Sequential dispatch on the client." and, in the same note, "If you need parallel data fetching, use data fetching in Server Components, or perform parallel work inside a single Server Function or Route Handler." (nextjs.org/docs/app/getting-started/mutating-data, "Invoking Server Functions"; guide anchor `/docs/app/guides/server-actions#sequential-dispatch-on-the-client`; Next 16.4.6 installed). Spec 225's follow-up observed that `router.refresh` shares the same queue. React Query fires every `queryFn` in parallel, but each is a server action, so the browser queue turns N fetches into an N-step chain.

The repo has one mitigation: `src/features/overview/lib/read-cohorts.ts` batches Home's reads (`snapshots`, `salary`, `planner`, `expenses`, `trades`) into one `getOverviewReads` action through `OverviewReadContext`. It is provided only inside Home (`src/app/dashboard/(overview)/dashboard-overview.tsx:29`), and hooks fall back to their individual action when there is no provider above them (for example `src/features/assets/hooks/use-snapshots.ts:17-22`).

### F2. What mounts, and where

The dominant fan-out is the dashboard layout, not Home:

- `src/app/dashboard/layout.tsx` renders `TimelineSummaryPublisher` inside `VaultGate` on every dashboard route. It calls `usePublishSummaryOnUnlock` (`src/features/investment-api/hooks/use-publish-on-unlock.ts:73-90`), which mounts snapshots, planner settings, expenses, `useInvestableBudgets` (salary, planner, expenses, snapshots, household plan), trades, household plan, profile, salary, dividends, then `useStockPrices`, `useExchangeRate` (~line 117) and `useTaxReliefs` (~line 309).
- `src/components/layout/dashboard-navbar.tsx:45` mounts `useHousehold`.
- Home mounts snapshots, salary, expenses, planner settings and (freedom card) the household plan.
- The layout publisher is outside `OverviewReadProvider`, so its reads use the unbatched per-action fallback. Keys are shared with Home, so React Query dedupes to one fetch per key, but the winning fetch is the unbatched one.

Server-prefetched by `OverviewPrefetch` (`src/features/overview/components/overview-prefetch.tsx:21-45`): snapshots, salary, planner, expenses, household plan. Not prefetched: trades, profile, dividends, exchange rate, stock prices, tax reliefs, household. That set is background data for the published summary; Home does not paint from it.

### F3. Probe capture (measured evidence, prod, 2026-12-21)

The owner locked via `POST /api/vault/lock` and reloaded, so the query cache was empty at the PIN. t=0 is the PIN `POST /api/vault`.

| Event                                                                                                     | Time (s)    |
| --------------------------------------------------------------------------------------------------------- | ----------- |
| `POST /api/vault`                                                                                         | 0 - 0.55    |
| `GET /api/vault`                                                                                          | 0.55 - 0.78 |
| `router.refresh` RSC `/dashboard`                                                                         | 0.55 - 1.73 |
| `vault-status` success                                                                                    | 0.78        |
| PIN screen gone; all 11 data keys ADDED and start fetching                                                | 0.80        |
| `HydrationBoundary` setState (snapshots, salary, planner-settings, expenses, plan-input); Home text shown | 1.75        |
| Last server action ends                                                                                   | 5.58        |

- The 11-12 keys added at 0.80s together: snapshots, planner-settings, expenses, salary, plan-input, equity-trades, stock-prices `""`, exchange-rate, profile, equity-dividends, tax-reliefs, household.
- No `invalidate` event on any data key; only `vault-status` was invalidated.
- Server actions ran strictly one at a time, in this order: `getSnapshots` 0.81-1.84 (it waits behind the RSC refresh in the same queue), `getPlannerSettings`, `getExpenses`, `getSalaryRecords`, `getHouseholdPlanInput`, `getTrades`, `fetchExchangeRate`, `getProfile`, `getDividends`, `getTaxReliefs`, `getHousehold`, `publishInvestmentViews`, `fetchStockPrices`, `publishInvestmentSummary`, `publishInvestmentViews` x3, `publishInvestmentSummary`. So `publishInvestmentViews` runs 4 times and `publishInvestmentSummary` twice per unlock.
- The earlier capture (Home at 3.22s) also showed the gate opening (1.84s) before its RSC response ended (3.20s).

### F4. Root cause

Inferred from two captures plus code; to be proven by a unit or dev test in the first implementation task.

1. **The reveal does not wait for the refreshed payload (primary cause).** `VaultGate` mounts children only after `onUnlocked` (`src/components/layout/vault-gate.tsx:28-29`). `revealWhenReady` (`src/features/auth/components/vault-unlock-flow.tsx:~88-110`) awaits `refreshed`, which resolves when `isRefreshing` from `useTransition` goes false (`:98-102`, `:119-129`). `router.refresh()` is fire-and-forget inside `startTransition`, so the transition's pending state most likely ends before the refreshed RSC payload commits. Both captures show the gate opening before the payload (0.80s vs 1.75s; 1.84s vs 3.20s). Spec 225's "wait for refresh" therefore does not wait. The layout subtree mounts with an empty cache, adds all 11-12 keys, and fires their fetches.
2. **Prefetched keys are fetched twice.** `hydrate` skips queries that are already fetching (`@tanstack/query-core` 5.97.0 `hydration.js:128`). When the payload lands (1.75s) the five prefetched keys are already in flight, so hydration is skipped for them and the client fetch overwrites later. This replaces the earlier "invalidated flag" theory.
3. **Candidate "blanket `invalidateQueries()`" is refuted.** With an empty cache it only hits `vault-status`. On the auto-lock path (cache populated) it marks cached data stale, but its default `refetchType: 'active'` means no extra fetch, because nothing data-bound is mounted while locked. It can stay or be narrowed; it is a minor point, not a cause. `staleTime` is already 5 minutes (`src/components/layout/providers.tsx:13-19`) and is not involved.
4. **Duplicate publishes.** Four view effects (`use-publish-on-unlock.ts:343-382`) re-fire as their derived keys settle and are deduped only against the last or in-flight key (`:346-350`). The summary effect (`:384-389`) depends on `surplus`, a new object on every render, and on `investableKey` / `holdingsKey` going from undefined to defined. `published` is set only when `result.published > 0` (`:137`, `:335`), so a publish that returns 0 is retried. Each of these costs a serialized action of about 150-250ms, and they sit at the back of the chain.

## Options

**R1 alternatives for the reveal wait** (all keep `DATA_WAIT_TIMEOUT_MS` as the fallback):

- **R1a, server-driven signal (recommended).** The layout already passes `initiallyUnlocked={isVaultUnlocked}` computed on the server (`src/app/dashboard/layout.tsx`). After `router.refresh()` the refreshed payload carries `isVaultUnlocked = true` and the page's hydrated state in the same response. `VaultLockProvider` keeps its own `locked` state, so add an effect that sets `locked` to false when the prop flips from false to true, and have `revealWhenReady` resolve on that. It fires exactly when the new layout commits, which is when the `HydrationBoundary` state is applied for new queries, so no extra request, no new dependency and no reliance on transition timing. Cons: couples the unlock flow to the provider's prop; needs a test that the prop flip is what resolves the wait.
- **R1b, `HydrationBoundary` commit callback.** A tiny client component inside `OverviewPrefetch` signals via context after mount. Pros: signals data presence, not just layout commit. Cons: Home is not mounted while locked (the gate is above it), so the signal has to cross the gate; more plumbing and it only works for Home, not other dashboard routes.
- **R1c, `router.refresh` replacement.** Fetch the data through one batched action and `setQueryData` instead of an RSC refresh. Pros: no RSC wait. Cons: duplicates the prefetch path and loses server-side hydration; rejected.

**R2 (option D from the first draft, kept).** The layout publisher's non-Home reads (trades, profile, dividends, exchange rate, stock prices, tax reliefs, household) start after Home has painted, via an `enabled` flag threaded through the hooks it calls (default unchanged for other callers). Option D2 (wrapping the layout publisher in `OverviewReadProvider` so its reads join the batched cohort) stays optional.

**R3, publish once per unlock.** Settle-gate or debounce the four view effects and the summary effect, stabilise the `surplus` dependency (depend on its primitive inputs or a memoised key rather than a fresh object), and keep the existing last-key dedupe. Optionally set `published` only after the settle gate so a 0-published result does not loop.

**B (more server prefetch)** and **C (route handlers for reads)** remain as before: B slows the RSC response for data Home does not paint from; C needs a `§3.3` `SOFT` override, repeats `requireUserId()` then `getVaultDekSession()` in each handler (`§2.3`), and rewrites every `queryFn`. Neither is needed if R1-R3 work.

## Recommendation

Do R1a + R2 + R3.

1. Make the reveal wait for the refreshed payload through the server-driven `initiallyUnlocked` flip (R1a), so the layout mounts after hydration and the five prefetched keys are never fetched twice. Keep the 6s timeout fallback.
2. Defer the layout publisher's non-Home reads until Home has painted (R2).
3. Publish once per unlock: settle-gate the four view effects and the summary and stabilise `surplus` (R3).

Rationale: R1a fixes the primary cause with no new request and no `SOFT` override; R2 removes the long tail from ahead of anything visible; R3 removes five wasted serialized actions. None touches an encrypted path or the actions' `requireUserId()` then `getVaultDekSession()` order.

## Solution shape

- `src/features/auth/components/vault-lock-context.tsx`: `VaultLockProvider` follows `initiallyUnlocked` flips from false to true (an effect), calling the existing unlock path without overriding an identity invalidation.
- `src/features/auth/components/vault-unlock-flow.tsx`: `revealWhenReady` resolves when the refreshed payload has committed (the provider flip) instead of when `isRefreshing` goes false; `DATA_WAIT_TIMEOUT_MS` stays as the fallback. The filterless `invalidateQueries()` may be narrowed; it is not required.
- `src/features/investment-api/components/timeline-summary-publisher.tsx` and `src/features/investment-api/hooks/use-publish-on-unlock.ts`: non-Home reads gated until Home has painted; view and summary publishes settle-gated, `surplus` dependency stabilised. What is published does not change, only when.
- Hooks in other features gain at most an optional `enabled` parameter defaulting to today's behavior.
- No encryption-touching code path changes; server actions and `OverviewPrefetch` are unchanged.

## Out of scope

- Route handlers or RSC for reads (option C) and any `§3.3` override.
- New server prefetches beyond the existing five (option B).
- Changing `OverviewPrefetch` or any server action.
- The dividend auto-scan placement (done in the 225 follow-up), skeleton design, stock-price polling interval, `useVaultStatus` behavior.
- Any change to the content of what the investment API publishes.
- Editing `node_modules`, adding dependencies, or touching `.claude/**`.

## Acceptance

- [x] Unit or dev test, first task: the reveal does not call `onUnlocked` before the refreshed payload commits (a simulated `isRefreshing` flip with no payload must not unlock; the `initiallyUnlocked` flip must), and the timeout fallback still unlocks.
- [x] Unit test: gated publisher queries do not start until the gate opens, start immediately on non-Home routes.
- [x] Unit test: `publishInvestmentViews` and `publishInvestmentSummary` are each called at most once per unlock for a given settled input set, and a result with 0 published does not loop.
- [x] `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test:ci`, `pnpm build` green.
- [ ] Prod recapture (owner, same method as F3): no client fetch of the five hydrated keys (snapshots, salary, planner-settings, expenses, plan-input); Home still shown at or before the current time (about 1.75s in the probe capture) with no layout shift regression from 225; `publishInvestmentViews` and `publishInvestmentSummary` at most once each; the last server-action POST ends at or before 4.0s from t=0 (target, to be confirmed by the first open question).
- [ ] Recapture shows no non-Home read started before Home text appears.
- [ ] Spec hash matches at impl PR time.

Acceptance bookkeeping, 2026-12-23 (spec 234). Gates: CI succeeded on `f93aa5f` (format, lint, typecheck, tests, build).

Unticked: prod recapture (2026-12-23 and 2026-12-24, prod `834c8de`, record in spec 231). Passed: none of the five hydrated keys fetched client-side; `publishInvestmentSummary` once per unlock. Not met: `publishInvestmentViews` was called 4 times per unlock (the code publishes each of the four views separately); Home shown at 2.33s to 3.25s, later than about 1.75s; last action ended at 4.51s to 5.50s, not by 4.0s (approved spec 231 (shipped, impl 941e316) replaces this target: "the publisher's first action starts within 0.5s of Home visible on both paths, no hydrated-key refetch, summary published once."). Layout shift measured 0.0016 to 0.0027 on desktop; no earlier figure to compare. 375px not measured; the owner's by-eye check on his phone and PC was "Yes, both steady", 2026-12-24.

Also unticked: "no non-Home read before Home text" (the publisher's own reads started 0.35s to 0.38s after Home, but `getHousehold` started before Home in runs 1 and 2); the spec hash was not verified.

## Risk & reversibility

- **Blast radius**: unlock flow, the vault lock provider, and the investment-API publisher. A wrong signal could leave the user on "Loading your dashboard..." until the 6s fallback, or unlock before data is ready as today; a wrong settle gate could delay or skip a publish.
- **Reversibility**: a single `git revert`; no migration, no data change.
- **Backout plan**: revert the implementation commit. The reveal returns to the transition flag and the publisher to mount-time reads.

## Open questions

- [x] Q: Is a last-POST target of 4.0s from the PIN right (the probe capture ended at 5.58s with the duplicate publishes), or should the bar be "after Home paint, any time"? - Owner: Clarence - A: Yes, 4.0s from the PIN (last server-action POST). (2026-12-21)
- [x] Q: Is a short delay (a few seconds) in publishing the investment-API summary and views after unlock acceptable under R2 and R3? - Owner: Clarence - A: Yes, a few seconds is fine. (2026-12-21)
- [x] Q: Do you want options B or C kept as follow-ups if the tail is still noticeable after R1-R3, knowing C needs a `§3.3` override? - Owner: Clarence - A: Yes, B and C stay follow-ups, not in this work. (2026-12-21)

---
id: 230
slug: idle-relock-refetch
area: fix
status: shipped
author: Claude (Sonnet 5.5)
created: 2026-12-21
approved: 2026-12-21
shipped: 2026-12-22
impl_pr: 'direct to main, 2ad0c07'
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

# Spec 230: Idle re-lock refetch and duplicate summary publish

Shipped under the number 227 (commits dcd8b59..e3aba20 on main); renumbered to 230 because 227 was already taken by `227-capture-help-text`.

## Problem

Spec 226 fixed the unlock reveal for the cold-load path (lock via POST, full reload, PIN). A prod recapture on 2026-12-21 shows two gaps left.

1. After the idle auto-lock and a PIN re-entry without reload, Home shows fast (2.36s) but the five server-hydrated keys (snapshots, planner settings, expenses, salary, household plan input) are all fetched again from the client, as serial server actions. 19 POSTs run and the last ends at 6.79s (226 target: 4.0s). On the reload path none of the five are refetched and the first burst ends at 2.77s.
2. `publishInvestmentSummary` still runs twice per unlock on prod, in both paths (after reload 15.33s and 16.16s; idle re-lock 5.51s and 6.53s, each right after a `publishInvestmentViews`). 226 R3 required once per unlock. The four view publishes are one per view and correct.

### Prod timeline, idle re-lock (t=0 at `POST /api/vault`)

| Event                                                                                                | Time (s)    |
| ---------------------------------------------------------------------------------------------------- | ----------- |
| `POST /api/vault`                                                                                    | 0 - 0.79    |
| `GET /api/vault`, RSC `/dashboard`                                                                   | 0.79 - 1.04 |
| PIN screen gone / Home shown                                                                         | 1.20 / 2.36 |
| getHousehold, getSnapshots, getPlannerSettings, getExpenses, getSalaryRecords, getHouseholdPlanInput | 1.2 - 3.74  |
| getTrades, fetchExchangeRate, getProfile, getDividends, getTaxReliefs                                | 3.94 - 4.63 |
| views, fetchStockPrices, views, SUMMARY #1, views, views, SUMMARY #2 (ends 6.79)                     | 4.83 - 6.79 |

## Constitution check

- Satisfies: `§2.1` and `§5.1` (no new plaintext path; reads stay server-side decrypt with the HttpOnly DEK cookie), `§2.3` (every action still runs `requireUserId()` then `getVaultDekSession()`; none added or loosened), `§2.4` (no data fetching in pages; the layout only passes a prop), `§2.7`, `§4.1` (all five gates before review).
- Overrides: none. No `HARD` rule touched. No new dependency, migration, server action or route.
- Governance files are not touched. The proposed layout edit is an ordinary `src/app/dashboard/layout.tsx` change.

## Investigation findings

Read-only code sweep at `f666c57`. No prod access; the timeline above is the owner's capture. An agent never types the PIN.

### F1. Why the idle path refetches (gap 1)

1. `use-idle-lock.ts:56-58` clears the query cache, calls `lock()`, and POSTs `/api/vault/lock`. The cookie is gone server-side, but no refresh is triggered, so the mounted layout's `initiallyUnlocked` prop (from `src/app/dashboard/layout.tsx:16,27`, `dek !== null` at the last render) stays `true`.
2. `VaultLockProvider` exposes that stale prop as `serverUnlocked` (`vault-lock-context.tsx:80`). `revealWhenReady` sets `awaitFlipRef.current = !serverUnlocked` (`vault-unlock-flow.tsx:132`), which is `false`. The `isRefreshing` effect (`:105-109`) then resolves the wait as soon as the `router.refresh()` transition ends. 226 showed that this transition ends before the refreshed payload commits (226 F4.1), so `onUnlocked` fires early. The 226 round-1 test `reveals promptly after a client-side lock when the server already reports unlocked` (`test/features/auth/vault-unlock-flow.test.tsx:282-312`) encodes exactly this assumption. In prod the assumption is false: every `lock()` caller (idle, sign-out) clears the cookie, so "client locked but server still unlocked" does not exist.
3. With the gate open early, the layout subtree mounts and its queries start. There are two ways this goes wrong, and either one is enough:
   - The payload has not committed, so `OverviewPrefetch`'s `HydrationBoundary` is still the one from the pre-lock render. Its state carries a `dataUpdatedAt` older than the 15-minute idle limit (`src/features/auth/constants.ts:4`), which is past `staleTime` of 5 minutes (`src/components/layout/providers.tsx:16`). Hydrated-but-stale data refetches on mount.
   - Mounted queries are already fetching when the fresh payload lands, and query-core `hydrate` skips queries already fetching (226 F4.2).
4. Cold-load contrast: after reload the prop is `false`, so `awaitFlip` is true and the reveal waits for the flip to `true`, which is when the fresh boundary is applied. This is why that path does not refetch.

`queryClient.clear()` is not itself the problem. It correctly drops decrypted data; the gap is that nothing guarantees the next mount sees a fresh server payload.

Confidence: high that the stale `serverUnlocked` and early reveal are the cause (code path and the existing test both show it, and it explains why only the no-reload path differs). Medium on which of the two mechanisms in item 3 dominates; the fix covers both, so this does not change the design.

### F2. Why the summary publishes twice (gap 2)

The summary effect (`use-publish-on-unlock.ts:400-405`) keys on `userId:day:investableKey:holdingsKey` and is gated by `summarySettled = tradesSettled && planningSettled && cashflowSettled` (`:236`). 226 stabilised `surplus` and the settle gate, but `investable` comes from `useInvestableBudgets()` (`:76`, `:133-136`), which calls `useInvestmentBudgets` (`src/features/assets/hooks/use-investment-budgets.ts:65-147`). That hook values holdings using `useStockPrices` and `useExchangeRate` (`:71-86`) and reports `estimatesReady` only when equity is known (`:138-147`). So:

- Trades, planning and cashflow settle first (about 3.9s to 4.6s in the timeline). `investable` is still undefined because equity needs quotes, so `investableKey` is `-` and summary #1 publishes without `investable`.
- `fetchStockPrices` lands (5.1s). Equity is known, `investableKey` changes, the effect re-runs with a new key, and summary #2 publishes with `investable`.

The two SUMMARY POSTs each directly follow a `views` POST, consistent with the quote and rate results retriggering the portfolio view and the summary together. The stock prices and exchange rate are inputs to the summary through `investable` but are not in `summarySettled` (the portfolio view has its own `pricesSettled`, `:240-248`, which the summary lacks). The same race explains the reload path.

Confidence: medium-high. It is the only dependency in the summary key that is driven by reads not covered by the gate, and it matches the pattern in both captures. Not yet proven by test; the first implementation task writes the failing test (Test plan T3) before the fix. If T3 passes on current code, stop and re-investigate (candidates: `published.current` never set because `result.published === 0` combined with an effect re-run; `day` rollover is ruled out by the 10-minute `DAY_CHECK_MS`).

Related, not a bug: quotes poll every 5 minutes, so equity and `investable` change and the summary republishes about every 5 minutes while the tab is open. That is the existing "publishes again when the investable figures change" behavior and stays unchanged (see Open questions).

## Options

**Gap 1, how the reveal learns the payload is fresh**

- **A, payload stamp (recommended).** `src/app/dashboard/layout.tsx` passes a per-render `payloadId` (for example `crypto.randomUUID()`) to `VaultLockProvider`. The provider tracks stamp changes instead of the `false -> true` flip, and `revealWhenReady` always awaits a stamp change after `router.refresh()` (keeping `DATA_WAIT_TIMEOUT_MS` as the fallback). No dependence on the `initiallyUnlocked` value, so cold load, idle re-lock and any future lock source behave the same. Pros: one rule, no stale-prop state. Cons: one new provider prop; the layout is non-deterministic per render (acceptable in a server component).
- **B, refresh on lock.** After the idle lock POST completes, call `router.refresh()` so the prop flips to `false`, restoring the existing flip logic. Pros: no new prop. Cons: an extra RSC render while locked; a race if the user submits the PIN before the lock refresh lands (a stale `false` payload could arrive after the unlock refresh); the wait still depends on the prop value.
- **C, provider-side stale flag.** `lock()` sets a "server stale" ref so `serverUnlocked` reads `false`. Does not work alone: the refreshed payload keeps `initiallyUnlocked === true`, so no flip ever arrives and the reveal would wait the full 6s. Needs A's stamp anyway.

**Gap 2**

- **D, extend the settle gate (recommended).** Add quote and rate settling (`pricesSettled && (fx.isSuccess || fx.isError)`, the same terms the portfolio view uses) to `summarySettled`. A failed or empty-holdings read counts as settled, so the summary still goes out without `investable` as today.
- **E, debounce the publish.** Rejected: timing-based, hides the cause, adds latency.

## Recommendation

Do A + D.

## Solution shape

- `src/app/dashboard/layout.tsx`: pass `payloadId` to `VaultLockProvider`. No data fetching added; the page and `OverviewPrefetch` are unchanged.
- `src/features/auth/components/vault-lock-context.tsx`: accept `payloadId`; the effect that opens the gate fires on a stamp change when the unlock attempt is open (`!lockedByClientRef`), still ignoring a payload that lands after the user locked again and an invalidated identity. Expose `payloadId` (or a `serverPayloadVersion`) in the context in place of `serverUnlocked`.
- `src/features/auth/components/vault-unlock-flow.tsx`: `revealWhenReady` always awaits a fresh stamp; the `isRefreshing` shortcut and `awaitFlipRef` are removed; the timeout fallback and the unmount and `locked` effects stay.
- `src/features/auth/hooks/use-idle-lock.ts`: unchanged in behavior (clear cache, lock, POST). A comment states why the cache is cleared and the next unlock always waits for a fresh payload.
- `src/features/investment-api/hooks/use-publish-on-unlock.ts`: `summarySettled` also requires the quote and rate reads to settle. What is published does not change, only when.
- Tests: update `test/features/auth/vault-unlock-flow.test.tsx` (the `:282` test must now expect a wait for the stamp) and add the cases below. No encryption-touching code path changes.

## Out of scope

- Option B or C for reads from the 226 follow-up list (route handlers, extra prefetches) and any `§3.3` override.
- The 5-minute quote-driven summary republish (see Open questions), the view publish logic, and what the investment API publishes.
- Idle limit, `staleTime`, skeleton design, dividend auto-scan placement, `useVaultStatus`.
- Any change to `.claude/**`, `CONSTITUTION.md`, `AGENTS.md`, `CLAUDE.md`, workflows, or dependencies.

## Test plan

Written before the fix; T1 and T3 must fail on current `main`.

- T1 (`test/features/auth/vault-unlock-flow.test.tsx`): render with `initiallyUnlocked` true, call `lock()` (idle path), submit the PIN, end the refresh transition with no new payload. Assert `onUnlocked` is not called. Then change `payloadId` and assert it is called once, with no new fetch of hydrated keys. Fails today: the transition end reveals.
- T2 (same file): after a stamp change that arrives while the user has locked again (`lock()` after `beginUnlock`), the gate stays closed; an invalidated identity never opens; the 6s fallback still reveals when no payload arrives; a rejected PIN does not refresh.
- T3 (`test/features/investment-api/publish-on-unlock.test.tsx`): trades, planning and cashflow inputs settled, quotes pending, holdings non-empty. Assert `publishInvestmentSummary` is not called. Resolve quotes and rate; assert exactly one call, with `investable`. Variants: quote read fails (one call, no `investable`); no holdings (one call without waiting for quotes); rate read fails (one call).
- T4: integration-style check with a real `QueryClient` and `HydrationBoundary`: after a cleared cache and reveal on stamp change, the five keys have `fetchStatus === 'idle'` and `dataUpdatedAt` from the fresh payload.
- Existing 226 tests stay green except the one re-expressed in T1.

## Acceptance

- [ ] T1-T4 added; T1 and T3 shown failing before the fix.
- [x] `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test:ci`, `pnpm build` green; existing 226 tests pass (the one re-expressed in T1 aside).
- [ ] Prod recapture, idle re-lock, same method as 226 F3: none of the five hydrated keys is fetched client-side; the last server-action POST ends at or before 4.0s from t=0; PIN screen gone and Home shown no later than in the 2026-12-21 capture (1.20s and 2.36s); reveal is bounded by the payload commit, well under the 6s fallback.
- [x] Prod recapture, reload path and idle path: `publishInvestmentSummary` runs exactly once per unlock; `publishInvestmentViews` stays at one per view.
- [ ] No regression for sign-out, identity invalidation, rejected PIN or the fallback timeout.
- [ ] Spec hash matches at impl PR time.

Acceptance bookkeeping, 2026-12-23 (spec 234). Gates: CI succeeded on `f93aa5f` (format, lint, typecheck, tests, build).

Prod recapture, 2026-12-23 and 2026-12-24 (`834c8de`, record in spec 231): `publishInvestmentSummary` once per unlock on both paths; `publishInvestmentViews` called 4 times, one per view as the code publishes each of the four views separately (the capture did not record which view each call carried).

Unticked: T1-T4 (tests exist, but T1 and T3 failing before the fix was not verified); idle recapture (no hydrated key fetched client-side, Home at 2.33s is within 2.36s, reveal well under 6s; but the PIN screen was gone at 1.32s, later than 1.20s, and the last action ended at 4.51s, not by 4.0s; approved spec 231 (shipped, impl 941e316) replaces this target: "the publisher's first action starts within 0.5s of Home visible on both paths, no hydrated-key refetch, summary published once."); sign-out, identity invalidation and rejected PIN were not checked on prod, and the fallback timeout never fired there (the reveal fallback could undo a client lock, fixed by spec 234); the spec hash was not verified.

## Risk & reversibility

- **Blast radius**: unlock flow, vault lock provider, dashboard layout prop, and the summary publisher. A wrong stamp wiring could hold the user on "Loading your dashboard..." until the 6s fallback on every unlock; a wrong settle gate could delay or skip the summary (a failed quote read is handled as settled to avoid that).
- **Reversibility**: single `git revert`; no migration, no data change.
- **Backout plan**: revert the implementation commit; the reveal returns to the transition flag on the idle path and the summary to the trades, planning and cashflow gate.

## Open questions

- [x] Q: Is stamp-based reveal (A) acceptable, with the layout adding a per-render id, or do you prefer the refresh-on-lock approach (B) despite its race and extra render? - Owner: Clarence - A: A. Per-render `payloadId` stamp from the dashboard layout; the reveal always awaits a stamp change after `router.refresh()` (6s fallback), replacing `serverUnlocked` and `awaitFlip`. Not refresh-on-lock. (Approved 2026-12-21)
- [x] Q: The summary republishes about every 5 minutes while the tab is open because quote polling moves `investable`. Keep (current "figures changed" rule), or round or exclude quote-driven figures from the key? - Owner: Clarence - A: Keep the roughly 5-minute quote-driven summary republish; a separate decision later. (Approved 2026-12-21)
- [x] Q: Is "last POST at or before 4.0s" still the bar for the idle path, given it also rebuilds the five hydrated reads from the server render? - Owner: Clarence - A: Yes. Idle-path bar is last server-action POST at or before 4.0s after the PIN POST. (Approved 2026-12-21)
- [x] Q: If T3 does not fail on current code, may the implementer extend the investigation (for example a prod probe on `published.current` when `published === 0`) before changing the gate? - Owner: Clarence - A: Yes. If T3 passes on current code, dig further before claiming a fix and report findings. (Approved 2026-12-21)

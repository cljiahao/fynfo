---
id: 229
slug: unlock-hydration-refetch
area: fix
status: shipped
author: Claude (Sonnet 5.5)
created: 2026-12-22
approved: 2026-12-22
shipped: 2026-12-22
impl_pr: 'direct to main, 46f5b51'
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

# Spec 229: Post-unlock refetch of the five server-hydrated Home keys

## Problem

Spec 230 shipped (dcd8b59..e3aba20) and the Home IA revision (228a-f) landed. Prod capture #5 (2026-12-22, t=0 at the PIN POST) shows the five keys that `OverviewPrefetch` hydrates (snapshots, salary, planner settings, expenses, household plan input) are fetched again from the client on both unlock paths, as serial server actions. Capture #4 (after 226, before 230 and 228) showed no refetch on the reload path.

- Run 1 (lock via POST, reload, PIN): `POST /api/vault` 0-1.31, `GET /api/vault` 1.31-1.57, RSC `/dashboard` fetch 1.31-1.50 (headers only, body streams later), PIN screen gone 1.67, Home "At a glance" 2.73. From 1.67, 17 serial server actions: getHousehold, getSnapshots (1.97-2.45), getPlannerSettings, getExpenses, getSalaryRecords, getHouseholdPlanInput, getTrades, fetchExchangeRate, getProfile, getDividends, getTaxReliefs, publishInvestmentViews, fetchStockPrices, views x3, publishInvestmentSummary (once). Last ends 5.23s (target 4.0s).
- Run 2 (idle auto-lock, no reload, PIN): POST 0-0.66, `GET /api/vault` 0.66-0.87, two RSC `/dashboard` fetches (0.67-0.79 and 0.88-1.04), gate opened 0.87, Home 1.68, same 17 actions in the same order, last ends 4.41s.

Every extra read is a decrypting server action that the Home prefetch already did. Because server actions run one at a time, the five duplicates delay `getTrades` through the publish chain.

## Root cause

Confidence: high that the mechanism below is what fires the duplicate fetches (code evidence, one step inferred from timings); unverified at runtime until the prod probe in Open questions.

1. The gate opens when the layout commits, not when the page payload lands. `DashboardLayout` stamps `payloadId={crypto.randomUUID()}` (`src/app/dashboard/layout.tsx:27`). `VaultLockProvider` calls `unlock()` on `initiallyUnlocked && (flipped || restamped)` (`src/features/auth/components/vault-lock-context.tsx:76-87`). The layout awaits only `requireUserId()` and `getVaultDekSession()`, so it resolves in one round trip.
2. The page segment is slower and streams later. `OverviewPrefetch` awaits five decrypting reads before it renders the `HydrationBoundary` (`src/features/overview/components/overview-prefetch.tsx:21-43`). The fetch headers resolve at 1.50, the PIN screen is gone at 1.67 (layout committed), and Home content appears at 2.73. The gap of about 1s is the page chunk. Hypothesis (a) from the brief is therefore correct on timing, but the consequence is not a Home refetch, see 3.
3. A query observer outside the boundary mounts first. `TimelineSummaryPublisher` is rendered in the layout inside `VaultGate`, outside every `HydrationBoundary` (`src/app/dashboard/layout.tsx:36`, `src/features/investment-api/components/timeline-summary-publisher.tsx:36-41`). `usePublishSummaryOnUnlock` mounts `useSnapshots`, `usePlannerSettings`, `useExpenses`, `useHouseholdPlan`, `useSalaryRecords` and more (`src/features/investment-api/hooks/use-publish-on-unlock.ts:73-90`). Its only delay on Home is `useAfterFirstPaint` (rAF plus a 0ms timeout), which waits for the first paint of the loading skeleton, not for the page payload. At gate-open time the cache is empty (idle path: `queryClient.clear()` in `use-idle-lock.ts`; reload path: new client), so each observer starts a client fetch.
4. Hydration cannot stop a fetch already issued. In the installed `@tanstack/query-core` 5.97.0, `hydrate()` does `setState` on an existing query when the dehydrated `dataUpdatedAt` is newer (`hydration.js:97-107`), so the data lands, but the in-flight `queryFn` call is already a network POST. `HydrationBoundary` also hydrates existing queries in an effect, after commit (`react-query` `HydrationBoundary.js:47-49`), which is later still. This refines the 226 note ("hydrate skips fetching queries"): it does not skip, it just cannot cancel.
5. Home's own observers are not the cause. `DashboardOverview` renders inside the boundary, and new queries are built during render (`HydrationBoundary.js:39`), so Home sees data with `staleTime` 5 min (`src/components/layout/providers.tsx:16`). Hypotheses (c) and (e) are rejected: keys come from the same constants and `git diff f666c57 origin/main` shows `overview-prefetch.tsx` unchanged.

Why capture #4 was clean and #5 is not is unverified. Likely the page chunk used to arrive together with, or just after, the gate-open commit; 230 (gate opens on layout stamp alone) and 228 (heavier Home, more server work per prefetch) moved the race. The race is a property of the design, not of those commits.

The second RSC fetch in run 2 (0.88-1.04, right after the gate opened at 0.87) is unexplained. Nothing in `src/` besides `vault-unlock-flow.tsx:128` and `email-login-form.tsx:57` calls `router.refresh`, and no action calls `revalidatePath`. The likeliest cause is a `next/link` prefetch from the navbar, which mounts at gate-open. Unverified; it carries `Next-Router-Prefetch: 1` if so.

## Constitution check

- Satisfies: `§2.1` and `§5.1` (no change to encryption or DEK handling), `§2.3` (no server action change), `§2.4` (pages still compose features; any new code lives in feature barrels), `§2.7` (named exports), `§4.1` (gates).
- Overrides: none.

## Solution shape

Options:

**A. Layer the prefetch in the layout.** Move the dehydrate of the five keys into a layout-level boundary in the same segment as the stamp, so stamp and data arrive atomically.

- Pros: removes the race for every observer, including the publisher.
- Cons: every dashboard route pays five decrypting reads before its layout renders, contradicting the 225 rule that only multi-query pages prefetch; the layout becomes the data-fetching site (`§2.4` strain); slows non-Home unlocks.

**B. Hold the layout-level observers until the page payload has hydrated (recommended).** A tiny client component (for example `HydrationReady`, exported from the overview feature barrel) renders inside `OverviewPrefetch`'s `HydrationBoundary` and sets a flag in a small context or store owned by the layout (placed next to `VaultLockProvider`). `TimelineSummaryPublisher` on the Home route mounts only after that flag is set, or after a bounded fallback (suggested 4s) so a failed or slow prefetch cannot starve the summary. Off Home it mounts as today.

- Pros: scoped to the publisher and Home; no extra server work; keeps the gate and `useAfterFirstPaint` logic; the five reads are never started client-side when the prefetch succeeds.
- Cons: new cross-component signal; the summary publish starts after Home's data lands (it already starts after Home paints, so the delay is the same order); fallback timer adds a constant to tune.

**C. Make the publisher passive until data exists.** Give the publisher's five hydrated hooks `enabled` tied to `queryClient.getQueryData(key) !== undefined || elapsed`.

- Pros: no new context.
- Cons: touches five shared hooks or wraps them; `enabled: false` also suppresses retry-on-mount for other consumers; subtler to test.

**D. Open the gate from the page segment.** Emit the stamp from a client component inside the boundary, so the gate opens only when Home's payload is present.

- Pros: also removes the 1s PIN-screen hold on Home being a visual wait inside the skeleton.
- Cons: two stamp sources (layout for other routes, page for Home); the 6s fallback must stay; larger change to the 230 unlock contract.

Recommendation: B. It is the smallest change that matches the root cause (an observer outside the boundary mounting before the boundary), leaves 226/230 behavior intact, and the fallback bounds its failure mode. Pair it with probing the second RSC fetch (below), which may be a separate cheap fix.

Files for B (indicative): `src/features/overview/components/overview-prefetch.tsx` (render the signal inside the boundary), a new small client component plus context in `src/features/overview/` or `src/features/investment-api/`, `src/features/investment-api/components/timeline-summary-publisher.tsx` (wait for the signal on Home), `src/app/dashboard/layout.tsx` (provider placement, only if the context lives there). No migration, no new dependency, no encryption path touched.

## Out of scope

- Serial execution of server actions (a Next.js property) and reordering the publish chain.
- Making `getTrades`, `getProfile`, `getDividends` and the other non-hydrated reads server-prefetched.
- The 6s reveal fallback timer itself, except confirming it is not reached.
- The idle-lock stamp logic from 230.

## Acceptance

- [x] `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test:ci`, `pnpm build` green
- [x] Unit (jsdom): an observer mounted under the layout before a `HydrationBoundary` state lands starts a fetch (documents the mechanism); with the new gating, a publisher stub does not call the `queryFn` of the five keys when the boundary hydrates within the fallback window
- [x] Unit: the publisher mounts after the fallback when the signal never arrives, and immediately off Home
- [ ] Prod capture, reload path: none of getSnapshots, getSalaryRecords, getPlannerSettings, getExpenses, getHouseholdPlanInput is called as a client server action; last POST ends at or before 4.0s from the PIN POST
- [ ] Prod capture, idle re-lock path: same two conditions
- [x] `publishInvestmentSummary` runs once per unlock on both paths
- [x] The reveal does not wait for the 6s fallback on either path (PIN screen gone before 6s, no "Loading your dashboard" beyond the first RSC body)
- [ ] Spec hash matches at impl PR time

Acceptance bookkeeping, 2026-12-23 (spec 234). Gates: CI succeeded on `f93aa5f` (format, lint, typecheck, tests, build). Summary published once per unlock on both paths in the prod probe of 2026-12-23 (prod `f93aa5f`).

Prod recapture, 2026-12-23 and 2026-12-24 (`834c8de`, record in spec 231): on both paths the PIN screen was gone at 1.32s to 2.03s and the 6s fallback did not fire.

Unticked: both prod capture items (no hydrated key was fetched client-side on either path, but the last action ended at 5.46s (reload) and 4.51s (idle re-lock), not by 4.0s; approved spec 231 (shipped, impl 941e316) replaces this target: "the publisher's first action starts within 0.5s of Home visible on both paths, no hydrated-key refetch, summary published once."); the spec hash was not verified.

## Risk & reversibility

- **Blast radius**: the summary publish timing and the Home first load; a wrong signal could delay or skip the sealed summary until the fallback.
- **Reversibility**: single git revert, no data or schema change.
- **Backout plan**: revert the impl commit; behavior returns to today's duplicate fetches.

## Open questions

- [x] Q: Prod probe to settle the unverified parts: record per request the `Next-Router-Prefetch` header and initiator for the second RSC fetch in run 2, and log the order of "gate open", "publisher mount" and "HydrationBoundary effect" (temporary, not committed). — Owner: Clarence — A: Done as the owner's post-deploy prod recapture; no temporary probe code is committed.
- [x] Q: Fallback length for the publisher hold (suggest 4s, below the 6s reveal fallback)? — Owner: Clarence — A: 4s.
- [x] Q: If the second RSC fetch is a navbar link prefetch, accept it as is or add `prefetch={false}` on dashboard nav links in a follow-up? — Owner: Clarence — A: Accept as is for now; revisit after the recapture.
- [x] Q: Prefer B, or accept D for a cleaner Home-only contract at higher change cost? — Owner: Clarence — A: B.

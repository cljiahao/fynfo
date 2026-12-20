---
id: 224
slug: planner-values-hook
area: refactor
status: shipped
author: Claude (Sonnet 5.5)
created: 2026-12-20
approved: 2026-12-20
shipped: 2026-12-20
impl_pr: 'direct to main, 958b045'
supersedes:
constitution_satisfies:
  - '§2.4'
  - '§2.6'
  - '§2.7'
  - '§3.4'
  - '§4.1'
  - '§4.2'
constitution_overrides:
---

# Spec 224: Headless planner values for Home

## Problem

Spec 222c kept `<SalaryPlanner>` mounted inside `<div hidden>` on Home (`src/app/dashboard/(overview)/dashboard-overview.tsx:136-145`) for one reason: `FreedomCard` needs the `PlannerValues` the planner publishes through `onPlannerValuesChange`. Every Home load therefore builds the whole planner UI invisibly (flow chart, household breakdown, scenarios panel, settings sheet, a second error/skeleton card, a second Retry button). Nothing is shown, but the work, the extra DOM and the duplicate status cards are paid on the landing page. The value derivation also lives inside a 724-line component, reachable only by mounting it.

## Constitution check

- Satisfies: `§2.4` (Home composes; derivation moves into a feature hook, no data fetching in the page), `§2.6` (hook and values type exported through the `@/features/assets` barrel), `§2.7` (named exports), `§3.4` (kebab-case `use-*.ts` / `*.ts` files), `§4.1` (all gates), `§4.2` (new pure builder and hook are tested).
- Overrides: none. No `HARD` rule is touched. No server action, encryption path, migration or dependency changes; the hook reads only through existing query hooks.

## Investigation findings

What the hidden mount does today, and what Home actually depends on:

- **Value derivation** (`salary-planner.tsx:205-230`, `364-473`): latest salary-bearing record's `recurring`, expenses = `useExpensesOverride()` ?? rounded 12-month average (`calcRecentAvgExpense`), `computePlannerFigures` (already a pure shared function in `lib/planner-figures.ts`), household plan from `useHouseholdPlan()` when `state === 'ready'`, then `householdGoalsSeries`, a local `goalEnds()` helper, `computeExpenseDriftPct`, and the `safetyRelease` calc. The result is the 16-field `PlannerValues` published from a `useEffect`.
- **Existing partial coverage**: `useInvestableBudgets` (`hooks/use-investable-budgets.ts`) already recomputes the same figures headlessly with `computePlannerFigures` + `plannerFormSettings` for the Investments page, so the pattern is established. It returns only per-market budgets, not `PlannerValues`, so it cannot feed `FreedomCard`. `use-freedom-inputs.ts` consumes `PlannerValues` (`buildFreedomInput`) and owns `computeExpenseDriftPct`; it derives nothing from raw queries and is not a place for this. Neither is duplicated or changed; the new hook reuses `computePlannerFigures`, `plannerFormSettings`, `computeExpenseDriftPct` and `calcRecentAvgExpense`.
- **Side effects of the hidden mount** (all checked; none are needed on Home):
  - Debounced auto-save (`salary-planner.tsx:301-352`): skips the first render and only fires when the local `settings` state changes. Hidden, it is never edited, so it never writes. Settings are saved from the Settings page form (spec 222a, `settings/_sections/planner-section.tsx`, explicit Save) and from the visible planner on Wealth; neither path is affected.
  - `useExpensesOverride()` is read-only on Home (localStorage read); the hook reads it the same way.
  - `PlanningScenarios` runs `useScenarios(expanded)` with `expanded` false until the user opens it, so no scenario query fires on Home today.
  - There is no publish-on-unlock, surplus reporting or other write in `SalaryPlanner`. (`HouseholdSurplusReporter` belongs to the Household page and is unrelated.)
  - It does fire one real query on Home: `useHouseholdPlan()`. The hook must keep it, because `householdIncluded`, `budgetsMonthly`, `goalsMonthly`, `householdGoalsMonthlyByYear`, `householdGoalEnds` and `householdEarmark` feed the freedom projection.
- **Behavior difference to preserve**: the visible planner publishes values from its local, possibly unsaved form state (`settings` in `SalaryPlannerInner`), which `InvestmentBreakdown` on Wealth consumes live. The hidden mount never edits, so its values equal "saved settings" values. Therefore Wealth must keep local form state; only the arithmetic is shared.

## Solution shape

Share the arithmetic as a pure builder, add a thin headless hook for Home, and keep the visible planner's form state.

- **New `src/features/assets/lib/planner-values.ts`** (pure, no React):
  - Move `PlannerValues` and `EMPTY_PLANNER_VALUES` here from `salary-planner.tsx` (re-exported from the barrel unchanged so `monthly-plan.tsx`, `freedom-card.tsx`, `use-freedom-inputs.ts` imports keep working; the `lib` home also removes the `hooks -> components` type import in `use-freedom-inputs.ts:11`).
  - Move the `goalEnds()` helper here.
  - `buildPlannerValues(args): PlannerValues` where `args = { salary, expenses, settings (PlannerFiguresInput['settings']), snapshot, household (ready input | null), recentAvg, recentShort, expensesOverride, now }`. It calls `computePlannerFigures`, `householdGoalsSeries`, `goalEnds`, `computeExpenseDriftPct`, and computes `safetyRelease`. Returns the 16-field object; arrays are returned as built (stabilization stays in the callers, see below). It may also return the `plan`/`householdPlan` it computed (`{ values, plan, householdPlan }`) so `SalaryPlannerInner` does not recompute them for rendering; decide at impl by whichever keeps `SalaryPlannerInner` simpler.
- **New `src/features/assets/hooks/use-planner-values.ts`**:
  - `usePlannerValues(snapshot: SnapshotData | undefined, snapshotReady: boolean): PlannerValues | null`.
  - Queries (all existing hooks, same query keys, so cache is shared with the rest of Home and no new requests): `useSalaryRecords()`, `usePlannerSettings()`, `useExpenses()`, `useHouseholdPlan()`, `useExpensesOverride()`. The snapshot is passed in because Home already holds the `useSnapshots()` result and computes `latest`; the hook does not re-query it.
  - Returns `null` until salary, settings, expenses succeed and `snapshotReady` is true (snapshots loaded without error; `snapshot` may still be undefined for an account with no snapshots, as before); also waits for `useHouseholdPlan()` to settle (success or error) so the freedom card never first shows household-less figures and then jumps. (Today's mount publishes once without household and again when the plan arrives; see Open question 1.) A household error is treated as "household unavailable" (`householdIncluded: false`), as the mount does.
  - `now` captured once via `useState(() => new Date())`, matching `useInvestableBudgets`.
  - Result memoized on the query data and a stable `JSON.stringify` key for the two array fields (same reasoning as `useStableValue` in `salary-planner.tsx:121-127`), so `FreedomCard` gets a referentially stable value between unrelated renders.
  - Settings come from `plannerFormSettings(saved ?? DEFAULT_PLANNER_SETTINGS)`.
  - Exported from `hooks/index.ts` and the feature barrel.
- **`salary-planner.tsx`**: `SalaryPlannerInner` replaces its inline derivation (lines ~364-430) with `buildPlannerValues` fed from its local `settings` state, and keeps the publish `useEffect`, the debounced save, the form state and all rendering. `PlannerValues`/`EMPTY_PLANNER_VALUES` are imported from the lib file. `onPlannerValuesChange` stays (Wealth `monthly-plan.tsx` still uses it); it is not removed.
- **`dashboard-overview.tsx`**: delete the `<div hidden><SalaryPlanner/></div>` block, the `plannerValues`/`plannerReady` state, `handlePlannerValuesChange` and the `useState`/`useCallback` imports and the `SalaryPlanner`/`EMPTY_PLANNER_VALUES`/`PlannerValues` imports. Add `const plannerValues = usePlannerValues(latest, !assetsPending && !assetsError)`. Render `<FreedomCard planner={plannerValues} snapshot={latest} />` when `plannerValues !== null`. The visible error card is kept verbatim with its condition rewritten as `plannerValues === null && (salaryError || expensesError || settings.isError)`, same Retry handler. A snapshot error still renders neither card (as today, the planner never published; `LatestRecords` shows the assets error).
- **Unchanged**: `planner-section.tsx` (Settings explicit Save), `monthly-plan.tsx`, `FreedomCard`, `useInvestableBudgets`, `useFreedomAssumptions`, server actions, query keys. `useInvestableBudgets` is not migrated onto the builder here; leave as a possible follow-up.

Files changed: `src/features/assets/lib/planner-values.ts` (new), `src/features/assets/hooks/use-planner-values.ts` (new), `src/features/assets/hooks/index.ts`, `src/features/assets/components/salary-planner.tsx`, `src/features/assets/components/index.ts`, `src/features/assets/hooks/use-freedom-inputs.ts` (type import path only), `src/app/dashboard/(overview)/dashboard-overview.tsx`, plus tests below, plus `src/features/assets/index.ts` if the barrel re-exports are not already wildcard.

Size: roughly 130-160 lines of new source (builder about 70 moved/reshaped, hook about 60), minus about 45 deleted from `salary-planner.tsx` and about 25 from Home, so net source change is small, but total diff touched is about 250 lines including moves. This is a little over the 100-150 target because the builder is moved rather than written new; behavior-bearing new logic is about 100 lines. Tests add about 150 lines.

## Out of scope

- Changing any projection math, `FreedomCard` UI, or `computePlannerFigures`.
- Making the visible planner read saved settings instead of local form state, or removing `onPlannerValuesChange` from `SalaryPlanner`.
- Migrating `useInvestableBudgets` onto `buildPlannerValues`.
- The Settings page planner form (222a), debounced auto-save behavior, scenarios, household features.
- New dependencies, migrations, server actions, query-key changes.

## Acceptance

- [ ] `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test:ci`, `pnpm build` green
- [ ] New `test/features/assets/planner-values.test.ts`: `buildPlannerValues` returns the same 16 fields as the pre-change publish for fixed inputs covering: no salary, override vs average expenses, household ready with goals (series and ends sorted soonest first), household null, `safetyRelease` null when `savingsAmt` is 0
- [ ] New `test/features/assets/use-planner-values.test.tsx` (`renderHook` with a query client): null while any of salary, settings, expenses, household is pending or snapshot is undefined; values once ready; household error yields `householdIncluded: false`; value reference stable across re-renders with unchanged data; no mutation or write is issued
- [ ] Update `test/features/assets/overview-workflows.test.tsx`: replace the `closest('[hidden]')` assertion (line 229) with `expect(screen.queryByText('Gross Salary')).toBeNull()` and keep the freedom-card-appears assertion; the failed planner-settings test (around lines 270-300) still passes with the Retry button found without the `[hidden]` filter and `getPlannerSettings` refetched
- [ ] Existing planner tests (`planner-*`, `failed-reads`, `planning-scenarios`, `investment-*`, `planner-debounce-visibility`) pass unchanged; Wealth still feeds `InvestmentBreakdown` from live unsaved form values
- [ ] Manual: Home shows the freedom card with the same figures as before for the same data (compare before/after on a seeded account); DOM on Home contains no planner card or second skeleton; Settings planner Save still persists; Wealth planner edits still debounce-save once
- [ ] Spec hash matches at impl time

## Risk & reversibility

- **Blast radius**: Home freedom card figures and the shared `PlannerValues` type location; Wealth planner indirectly (arithmetic moved into the builder). The main regression risk is a field drifting between the builder and the old inline code, covered by the builder equivalence test; a second is the household-settle wait changing first-paint timing of the freedom card.
- **Reversibility**: single `git revert` of the impl commit; no data, schema or storage changes.
- **Backout plan**: revert the impl commit, which restores the hidden mount and inline derivation.

## Open questions

- [x] Q1: Wait for the household plan before showing the freedom card (proposed, avoids a visible figure jump) or keep today's publish-then-republish? Waiting delays the card by one query on households and holds it back if the household query is very slow (an error releases it). — Owner: Clarence — A: A: Wait for the household plan (proposed option), Clarence 2026-12-20
- [x] Q2: Accept the net change slightly above the 100-150 line target because the builder is moved out of the component (shared with Wealth), or limit the first cut to a Home-only hook that calls the existing pure helpers and leaves `SalaryPlanner` untouched (smaller, but the derivation then lives in two places)? Proposed: the shared builder. — Owner: Clarence — A: A: Shared builder (proposed option), Clarence 2026-12-20

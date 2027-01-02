---
id: 257
slug: monthly-plan-follow-up
area: feature
status: shipped
author: Claude (builder), requested by Clarence on 2027-01-02
created: 2027-01-02
approved: 2027-01-02
shipped: 2027-01-02
impl_pr: https://github.com/cljiahao/fynfo/commit/5d2fe5a3ff742e75d2a9321af61e562c1d2d999b
supersedes:
constitution_satisfies:
  - '§1.2'
  - '§2.2'
  - '§2.3'
  - '§2.4'
  - '§2.5'
  - '§2.6'
  - '§2.7'
  - '§3.2'
  - '§3.4'
  - '§4.1'
  - '§4.2'
  - '§4.4'
  - '§5.1a'
constitution_overrides: []
---

# Spec 257: Monthly plan follow-up to 254

## Problem

After using the spec 254 screen:

- A. Only someone who already knows would open a row; the sole hint is a small grey chevron
  (`planner-lines.tsx:384-392`).
- B. Open panels look oversized: 40px controls (`planner-lines.tsx:116,199,268`,
  `planner-expenses-choice.tsx:80,103`) beside 14px names and 12px reasons.
- C. While the household is locked its row is not drawn (`salary-planner.tsx:421-428`,
  `planner-lines.tsx:323`), leaving only a small note (`planner-household.tsx:99-108`), so the
  deduction looks removed and the headline is too high.
- D. "Try a what-if" belongs on the Freedom tab, and its freedom date cannot be compared with the
  live one: no household goals or budgets and no safety-fund release
  (`freedom-scenario-date.tsx:50-57`), and it is labelled "scenario basis" (`:85`).

Paths below are under `src/features/assets/components/` unless they start with another folder.

## Constitution check

- Satisfies: `§1.2` (arithmetic on the owner's own figures), `§2.2` and `§2.3` (no new mutation;
  Unlock reuses the existing `unlockHousehold` action and its gates,
  `household/actions/household-actions.ts:132-141`), `§5.1a` (`K_h` handling unchanged), `§2.4`,
  `§2.5` (client components: state and query hooks), `§2.6` (`useUnlockHousehold` is added to the
  household barrel), `§2.7`, `§3.2`, `§3.4`, `§4.1`, `§4.2`, `§4.4`.
- Overrides: none. No migration, no new dependency, no new server read on load.
- Amends 254: its "touch targets at least 40px" (254 section F) now applies to touch pointers only,
  and the what-if moves off Monthly plan.

## Solution shape

### A. Rows say they can be edited

```
Closed   ■  Insurance                    $240.00   Edit
            5% of take-home
Open     ■  Insurance                    $240.00   Done
            5% of take-home
              [ 5    ]  [Use 4.2%]
Locked   ■  Household                     Locked   Unlock
            Shared goals and budgets are not included
Fixed    ■  Savings                      $500.00
            A ninth of the $4,500 still missing
```

- The chevron goes. A fixed-width action column (`w-12 shrink-0 text-right text-xs`, `text-primary`,
  underlined) sits after the amount on every row, empty on Savings and Investing, so amounts align.
- Word by row: Expenses, Buffer, Insurance, Tithe, Allowance: "Edit" / "Done". Household (read-only
  panel): "Details" / "Hide".
- The word is plain text inside the existing row button (`planner-lines.tsx:407-415`): one button per
  row, nothing nested. The accessible name stays content-derived (name, reason, amount, word); no
  `aria-label`. `aria-expanded` and `aria-controls` stay.
- Openable rows get `hover:bg-muted/50` (with `-mx-2 px-2` on all rows so edges still align) and keep
  the focus ring. The word does not depend on hover.
- One row open at a time, the buffer-at-0 rule and hidden amounts (rows still open, word still shows)
  are unchanged.

### B. Compact panel controls

"Fine" is a mouse or trackpad; "coarse" uses Tailwind's `pointer-coarse:` variant, already used in
`market-allocation-table.tsx:258`.

| Control                                                                | Fine                                | Coarse                             |
| ---------------------------------------------------------------------- | ----------------------------------- | ---------------------------------- |
| Labels and "Plan on" legend                                            | `text-xs`                           | same                               |
| Radio option row                                                       | `min-h-7 gap-2 text-xs`, no spacing | `pointer-coarse:min-h-10`          |
| Radio dot                                                              | `size-3.5`                          | same (the label row is the target) |
| Percent field                                                          | `h-8 w-20 px-2`                     | `pointer-coarse:h-10`              |
| Own-figure money field                                                 | `h-8 w-32 px-2`                     | `pointer-coarse:h-10`              |
| "Use M%", "Remove this line", "Add a line"                             | `Button size="sm"`, `text-xs`       | `pointer-coarse:h-10`              |
| "Add a line" menu items                                                | default height                      | `pointer-coarse:min-h-10`          |
| Safety funds month inputs (`planner-safety-funds.tsx`, always visible) | `h-8 px-2`                          | `pointer-coarse:h-10`              |

- Do not set a text size on the inputs. `components/ui/input.tsx` gives `text-base md:text-sm`, which
  keeps 16px on phones so iOS does not zoom; add `pointer-coarse:text-base` for wide touch screens.
- Percent field and its buttons share one wrapping line (`flex flex-wrap items-end gap-2`); notes go
  below. Labels stay visible.

### C. The Household row stays when locked

| Household read (first match) | Row                                                                                                                    | Headline label                                      | Note under headline                        |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- | ------------------------------------------ |
| Data says `none`             | none                                                                                                                   | "You can invest each month"                         | none                                       |
| Data says `locked`           | amount "Locked", action button "Unlock" (name "Unlock household"), reason as in the sketch; row not openable           | "You can invest each month, before household goals" | removed (the row says it)                  |
| Data says `ready`            | as today, with "Details"                                                                                               | "You can invest each month"                         | the 50/50 note, when it applies            |
| No data, failed              | amount "Not loaded", action button "Retry" (refetches the plan; the row stays, button busy as "Retrying"), same reason | "You can invest each month, before household goals" | removed                                    |
| No data, first load          | none: it is not yet known whether there is a household                                                                 | "You can invest each month"                         | today's "Loading household commitments..." |

- Cached data wins over a failed refetch. Today `isError` shows the "could not be loaded" note even
  when the cached plan is already deducted (`salary-planner.tsx:261-265`).
- The plan read is prefetched on Home (`overview/components/overview-prefetch.tsx:40-41`), so loading
  is rare there.
- **Unlock happens in place.** `useUnlockHousehold` (`household/hooks/use-household.ts:89-99`) needs
  no PIN: the server unwraps `K_h` with the vault key already in the session, and success refreshes
  the household plan. Reuse it, with the same error toast as
  `household/components/household-locked.tsx:11-16`. The button is disabled and reads "Unlocking"
  while pending. Once the row is ready, focus moves to its row button. Unlock stays enabled while
  amounts are hidden (it changes no figure on its own, and new figures arrive masked).
- The locked and failed text in `HouseholdNote` is removed. The split bar has no household segment
  until the plan is ready, as today.
- With no salary record the rows are not shown, as today.

**Other users of the figure while locked: unchanged by this spec** (see Q1).

| Consumer                                          | While locked today                                                                       |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Published investable budgets                      | computed with no deduction (`hooks/use-investable-budgets.ts:66`)                        |
| Freedom, Investing and Overview planner figures   | same (`hooks/use-planner-values.ts:43-44`); Freedom says "Household goals not included." |
| Published planning view goals, cashflow household | left out (`investment-api/lib/view-planning.ts:71`, `view-cashflow.ts:212`)              |
| Published personal surplus                        | has no household input                                                                   |

### D. What-if moves to Freedom

- `PlanningScenarios` leaves `salary-planner.tsx:454-471` (and `scenarioHousehold`, `:349-350`). It
  goes at the bottom of `FreedomCard`'s content, outside the `usable` block, so it is there without
  assumptions too. Monthly plan's third column keeps only Safety funds.
- Button name, list-on-open read, limit of 10, conflicts, focus return, schema, backup and restore
  are unchanged.

**Starting inputs for "New what-if"** (built in `FreedomCard` from reads it or its tab already has):

| Scenario input                   | Source                                                               |
| -------------------------------- | -------------------------------------------------------------------- |
| `salary`                         | latest salary record's `recurring`, as `use-planner-values.ts:57-60` |
| `expenses`                       | `planner.expenses` (the chosen basis)                                |
| months, tithe, allowance, buffer | `plannerFormSettings(saved settings)`                                |
| `insurancePctInput`              | its `insurancePct` (renamed; the scenario schema is strict)          |
| `currentSavings`, `currentBonds` | latest snapshot                                                      |
| `householdMonthlyDeduction`      | `planner.goalsMonthly + planner.budgetsMonthly`, omitted when 0      |

These are saved settings, which is what the live Freedom date uses.

**The date.** The dialog receives the live `FreedomInput` that `FreedomCard` already builds, plus
today's household goals and budgets. A pure `whatIfFreedomInput` in `lib/scenario-plan.ts` first runs
`scenarioPlan` with `householdMonthlyDeduction` **replaced by today's** goals plus budgets, then
overrides only what the scenario changes:

| `projectFreedom` argument                                                                   | What-if value                                                                                  |
| ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `annualCost`                                                                                | 12 x (scenario expenses + scenario buffer + today's budgets)                                   |
| `monthlyInvesting`                                                                          | scenario plan `investmentAmt`                                                                  |
| `savingsMonthly`                                                                            | scenario plan `savingsAmt`                                                                     |
| `netMonthlyIncome`                                                                          | scenario plan `netAfterCpf`, null at 0                                                         |
| `safetyRelease`                                                                             | the live rule applied to the scenario plan (reserve months and the captured balances act here) |
| `householdGoalsToday`, `householdGoalsMonthlyByYear`                                        | live                                                                                           |
| `now`, `portfolio`, return, spread, withdrawal rate, target year, `dividendAvgMonthly`, cap | live                                                                                           |

- The safety-release rule moves from `lib/planner-values.ts:150-162` into one exported helper that
  both use.
- An unedited new what-if therefore gives exactly the live date: v2 runs the same
  `computeSalaryPlan` inputs and the same month's CPF ceiling.
- Dividends never moved the date: `dividendAvgMonthly` only feeds the coverage percentage
  (`lib/freedom-projection.ts:238-245,322`).
- The household's spare-savings offset stays today's even if the scenario changes expenses or
  reserves.
- Line shown: "What-if freedom date: Mar 2041, 5 months later than your live date" (or "earlier", or
  "same as your live date"), then the return and withdrawal rate as today. If only one side is "not
  reached within 60 years", show both dates instead of a difference; "already reached" stays.
- Under it, muted: "Uses today's portfolio, household and assumptions." While the household is
  locked or unavailable: "Household goals not included, as in your live date."
- The line hides only when the projection status is not `ok` or `no_portfolio`, as on the card. The
  `!latest` check (`freedom-scenario-date.tsx:76`) goes; with no snapshot the live card also starts
  from 0.
- **Saved scenarios** keep their stored inputs and money results. v1 keeps its own rules (flat CPF,
  5% insurance, no buffer). Only the date changes: it uses today's household, including for a
  scenario saved with a different deduction or none (Q2). The dialog's money breakdown keeps the
  captured deduction.

### Slices

Build in this order and push both together (after slice 1 alone, the old Monthly plan entry still
works but shows no what-if date). No file is in two slices.

| #   | Slice                 | Source files                                                                                                                                                                                                    | Tests (`test/features/...`)                                                                                                                                                                                                                                                    |
| --- | --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | D: what-if on Freedom | `freedom-card.tsx`, `planning-scenarios.tsx` (new live-input prop, optional so the planner still compiles), `scenario-dialog.tsx`, `freedom-scenario-date.tsx`, `lib/scenario-plan.ts`, `lib/planner-values.ts` | `assets/freedom-card`, `assets/freedom-scenario-date`, `assets/planning-scenarios`, `assets/planner-values`                                                                                                                                                                    |
| 2   | A, B, C and removal   | `planner-lines.tsx`, `planner-expenses-choice.tsx`, `planner-headline.tsx`, `planner-household.tsx`, `salary-planner.tsx`, `household/index.ts`, `planner-safety-funds.tsx`                                     | `assets/planner-lines`, `assets/planner-expenses-choice`, `assets/planner-headline`, `assets/planner-household-ui`, `assets/planner-household-masking`, `assets/planner-screen`, `assets/planner-safety-funds`, `assets/failed-reads`, `privacy/planner-state-line-visibility` |

Tests to add:

- Slice 1: an unedited new what-if equals the live date, with household goals, budgets and a safety
  release; raising expenses reads "later"; locked household; a v1 fixture keeps its money figures;
  no snapshot.
- Slice 2: each row's word and `aria-expanded`, one button per row; all five household states; Unlock
  success, error toast and focus; cached data over a failed refetch; headline labels; Monthly plan
  has no what-if.

## Out of scope

- Withholding or relabelling published or Freedom figures while the household is locked.
- The what-if dialog's own controls and the Safety funds layout (Q3 resizes only its month inputs).
- Changing plan, scenario or projection maths, or recomputing the household offset per scenario.

## Acceptance

- [x] `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test:ci`, `pnpm build` green.
- [x] Every openable row shows its word and it flips when open; Savings and Investing have none;
      amounts line up.
- [ ] With a mouse the controls match the B table; with touch every target is at least 40px and no
      input zooms on iOS. (iOS zoom not tested on a device; 16px computed under touch emulation.)
- [x] Each household state renders as in the C table; no household shows no row; Unlock works without
      leaving the tab.
- [x] Monthly plan has no what-if; Freedom does, with the saved scenarios listed.
- [x] An unedited new what-if reads "same as your live date", unlocked and locked.
- [x] Hidden amounts: no plan figure in any text, value or accessible name; scenario editing stays
      disabled.
- [x] Browser, desktop (about 1140px) and 375px, light and dark: no horizontal scroll or clipping.
- [x] Browser, keyboard only: open, edit and close each row, Unlock, and open a what-if; focus is
      visible and returns as before.
- [x] Browser, hidden amounts, and a locked (fresh session before unlocking) and unlocked household.
- [ ] Spec hash matches at impl PR time.

## Risk & reversibility

- **Blast radius**: Monthly plan and Freedom screens. No stored or published figure changes. The date
  shown on saved scenarios can differ from before.
- **Reversibility**: git revert; no data or schema change.
- **Backout plan**: revert both slices together (reverting only slice 2 restores the old entry point
  without a date).

## Open questions

- [x] Q1: While locked, published investable budgets and the Freedom date are too optimistic. Change
      them? **Recommended: not in this spec**; Unlock on the plan now makes it easy to fix, and
      withholding figures needs its own decision. — Owner: Clarence — A: Clarence,
      2027-01-02: not in this spec; figures while locked stay as they are.
- [x] Q2: Should a saved what-if's date use today's household or the amount captured with it?
      **Recommended: today's**, like the portfolio and assumptions, so the comparison with the live
      date is fair. — Owner: Clarence — A: Clarence, 2027-01-02: today's household amounts.
- [x] Q3: Make the always-visible Safety funds month inputs (`planner-safety-funds.tsx`, `h-10`)
      compact too? **Recommended: yes**, same B sizes, adding that file to slice 2. — Owner:
      Clarence — A: Clarence, 2027-01-02: yes, the same compact B sizes.

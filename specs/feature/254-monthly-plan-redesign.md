---
id: 254
slug: monthly-plan-redesign
area: feature
status: shipped
author: Claude (builder), requested by Clarence on 2027-01-01
created: 2027-01-01
approved: 2027-01-01
shipped: 2027-01-02
impl_pr: https://github.com/cljiahao/fynfo/commit/815acb30cba1bc07cae7fe93fbe2a88fa5b1ffe7
supersedes:
constitution_satisfies:
  - '§1.2'
  - '§2.1'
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
  - '§5.4'
constitution_overrides: []
---

# Spec 254: a simpler Home > Monthly plan

## Problem

The Monthly plan tab does not lead with its answer, how much can be invested each month. It opens on
salary and an expenses field, then a donut, a legend, progress bars, a settings sheet and saved
scenarios, and settings live away from the lines they change. A status message, the scenario figures
and backups also have faults (see "Fixes").

## Constitution check

- Satisfies: `§1.2` (arithmetic on the owner's own settings, no recommendation to trade), `§2.1` and
  `§5.4` (no new stored amount; the own expenses figure stays in the browser), `§2.2` and `§2.3`
  (the one new mutation is a server action with the existing gates), `§2.4` (`monthly-plan-tab.tsx`
  keeps composing from the feature), `§2.5` (every new component is a client component: it uses
  state, query hooks or amount visibility), `§2.6`, `§2.7`, `§3.2`, `§3.4`, `§4.1`, `§4.2`, `§4.4`.
- Overrides: none. No migration and no new dependency.

Earlier decisions this reverses:

| Spec | Decision                                                                         | Now                                                          |
| ---- | -------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| 176  | A1: the stacked bar was replaced by a donut                                      | A stacked bar again                                          |
| 237  | `PlannerSettingsSheet` is the only editor of its settings (`Edit plan settings`) | No sheet; each setting is edited on its own line             |
| 237  | The dividend settings are edited in the plan settings                            | Edited on the Freedom tab                                    |
| 193  | Dividend threshold and share sit in the settings sheet                           | Moved, as above                                              |
| 193  | "Planned savings rate" is shown beside expenses                                  | Removed from this tab; Freedom keeps its savings rate        |
| 103  | One scenario model, flat 20% CPF                                                 | A second model for new scenarios; old ones compute as before |

## Solution shape

### A. Screen

At `lg` and up the tab uses its full width, like the other Home tabs, in two columns (`lg:grid-cols-3`):
the plan card spans two (headline, split bar, income line, line rows), and safety funds and the
what-if sit in the third. Below `lg` they stack in that order. The "Planner" title and description go;
the headline label is the plan card's heading.

#### Headline

Label "You can invest each month", the amount large (`plan.investmentAmt`), then "N% of your $X
take-home" where N is `Math.round(plan.investmentPct * 100)` and X is `plan.netAfterCpf`.
"Safety short" means the combined remainder `R = max(goalsNeeded - goalsFunded, 0)` is above 0
(fix 1). "Over" means `plan.householdShortfallAmt > 0`.

| State (first match wins)                     | Shows                                                                                                                                                                                                                                                                                         |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reads loading, or failed with nothing cached | Today's skeleton (new shape) or "Couldn't load your planner" + Retry                                                                                                                                                                                                                          |
| No salary record                             | "Add a salary record to see what you can invest" linking `INCOME_ADD_RECORD_HREF`. No bar, income line or rows. Safety funds and what-if stay                                                                                                                                                 |
| Over                                         | "Nothing to invest this month", then today's warning (moved here, `role="alert"`, same facts): "$A a month over your take-home" (or "drawn from savings" when the household amount is above 0) and "Savings and investment are 0. Over N months this leaves C of E months of emergency fund." |
| Safety short, investing rounds to $0         | "$0", "All $S spare goes to your safety funds first" and the full-by sentence                                                                                                                                                                                                                 |
| Safety short                                 | Amount and percent, then "$S a month goes to your safety funds first" and the full-by sentence                                                                                                                                                                                                |
| Otherwise                                    | Amount and percent                                                                                                                                                                                                                                                                            |

- Full-by sentence, when `savingsAmt > 0`: "Keep setting that aside and they are full in about M
  months (Mon YYYY)." `M = Math.ceil(R / savingsAmt - 1e-9)`, counted from the current month.
- When the combined total covers both targets but one fund is short, the headline is the normal
  investing state; Safety funds says what to move.
- Safety short with `savingsAmt = 0` and not over: "Nothing is left for your safety funds after the
  lines below."
- Household, shown under the headline in any state with a salary: `HouseholdNote` unchanged
  (loading, load error, locked with "not final", default 50/50 split).
- Amounts hidden: every amount and percentage, including N and M and the date, goes through
  `mask`. Labels and state wording stay.

`planStateLine` (`salary-plan.ts:294-304`) is replaced by this and removed.

#### Split bar

- `ProgressBar` (`src/components/widgets/progress-bar.tsx`) with one segment per line with an amount
  above 0, in row order, coloured as today (`salary-planner.tsx:360-441`: expenses 8, buffer 10,
  insurance 4, tithe 7, allowance 12, household 2, savings 1, investing 6). About 10px high, rounded
  wrapper with a muted track.
- Segment width is `amount / max(net, sum of amounts)`, so an over-take-home plan still shows every
  part.
- The wrapper has `role="img"` and an `aria-label` of percentages only: "Take-home split: Expenses
  42%, Insurance 5%, ...". The rows are the visible text equivalent.
- Hidden: a plain muted track, no segments, label "Take-home split hidden". Spec 129 hides
  compositions; today's donut and its row percentages do not (`planner-flow.tsx:47-55,81-83`).
- No new dependency.

#### Income line

One line of small text: "Salary $A · CPF $B · take-home $C" and a link "From your latest salary
record" to `PAGE_ROUTES.INCOME`, where `B = salary - netAfterCpf`.

The line "Last 12 months, not planned: bonus ... · one-time ..." (`salary-planner.tsx:503-512`) is
removed (**decision**). Income already shows bonus and one-time pay per month in the chart "Salary, bonus and
one-time pay by month" (`salary-chart-content.tsx:33`) and per calendar year in the tax estimate
(`salary-summary.tsx:114-128`). It has no rolling 12-month total; the monthly chart shows the same pay, so none is added.
`trailingTwelveMonths` then has no caller; remove it, its export and its tests.

#### Line rows

Order: Expenses, Buffer, Insurance, Tithe, Allowance, Household, Savings, Investing. Each row has
its name, a one-line reason and its amount. No percentage column.

| Row       | Shown when       | Reason                                                                                                                                                 | Opens to                             |
| --------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------ |
| Expenses  | always           | Basis and trend (below)                                                                                                                                | section B                            |
| Buffer    | buffer % above 0 | "N% on top of expenses"                                                                                                                                | percent, Remove                      |
| Insurance | always           | "N% of take-home; premiums average M%" (the second part only when known)                                                                               | percent, "Use M%", the MediSave note |
| Tithe     | enabled          | "N% of take-home"                                                                                                                                      | percent, Remove                      |
| Allowance | enabled          | "N% of take-home"                                                                                                                                      | percent, Remove                      |
| Household | household ready  | "Your share of goals and budgets"                                                                                                                      | `HouseholdBreakdown`, unchanged      |
| Savings   | always           | "A ninth of the $R still missing", "All that is left, towards $R missing", "Safety funds are covered" (R is 0) or "Nothing left after the lines above" | not openable                         |
| Investing | always           | "What is left"                                                                                                                                         | not openable                         |

- **Expenses reason.** "12-month average", "3-month average", "Your own figure" or "No expenses
  recorded yet". A trend that is not steady (5% or more, `expense-trend.ts`) shows without opening
  the row: "12-month average; last 3 months N% lower" (or "higher"), and for the 3-month basis
  "3-month average; N% lower than your 12-month average". When any of the last 3 months has no
  expenses, no trend is shown, because it would read an import gap as lower spending. Hidden amounts
  mask N.
- **Insurance.** M is `insuranceHintPct` (`salary-planner.tsx:157,355`), rounded to one decimal. "Use
  M%" sets the line to M in one tap (the column is `NUMERIC`); it is absent when M is unknown or
  already set, and disabled when amounts are hidden. The note "Premiums paid from MediSave do not
  appear in expenses." stays in the open row.
- **Add a line.** A quiet "Add a line" button below the rows opens a `DropdownMenu` of the lines that
  are off: Buffer (added at 5%), Tithe, Allowance (each re-enabled with its saved percent). The new
  row opens with its input focused. The button is hidden when nothing is off. Insurance is never
  "off"; 0% shows $0.
- **Remove.** "Remove this line" inside the open row: tithe and allowance set `enabled` false (percent
  kept), buffer sets 0. Focus returns to "Add a line".
- A row stays rendered while it is open, so typing 0 or clearing an input does not make it vanish.
- Percent inputs are clamped 0-100 (tithe and allowance are not today,
  `planner-settings-sheet.tsx:203-206,230-233`, so 101 ends in "Could not save").
- One row open at a time. Form state stays in `SalaryPlannerInner`, so closing a row loses nothing.

#### Safety funds

A section headed "Safety funds" with Emergency fund and War chest. Each has the progress bar as
today, "$balance of $target" (balance above target is no longer clipped to the target,
`planner-targets.tsx:25`), its months input (today's rules: `planner-settings-sheet.tsx:84-116`) and
"N months of expenses". Under the pair:

- "Balances from your Mon YYYY snapshot: savings (emergency fund), bonds (war chest)." With no
  snapshot: "Add a snapshot to track these."
- When one fund is over its target and the other is short, with X = the smaller of the excess and the
  gap:
  - Combined total covers both (R = 0): "Move $X from savings to bonds to fill the war chest."
  - Combined total is short (R above 0): "Move $X from savings to bonds. $R more is still needed,
    and that is what the plan sets aside."
  - Mirrored when bonds are over: "from bonds to savings to fill the emergency fund".
- Example of the second: targets $6,000 and $18,000, savings $10,000, bonds $8,000. War chest is
  $10,000 short, X = $4,000, R = $6,000, and the Savings row also says $6,000.

#### What-if

A single quiet button "Try a what-if" at the bottom, `aria-expanded`. It opens today's saved
scenarios content; "Save current plan" becomes "New what-if" and the dialog title "Save current
plan" becomes "New what-if". The info popover, limit of 10, conflict handling and focus return are
unchanged. The list is still read only once opened.

### B. Expenses basis

The open Expenses row is a radio group (native radios in a `fieldset`, legend "Plan on"):

1. "12-month average $X" (default)
2. "3-month average $Y"
3. "My own figure" with an input, prefilled with the current amount when picked. Leaving it empty on
   blur returns to the 12-month average. Typing is kept in a draft so the radio does not jump.

The trend line under the field today (`planner-expenses-field.tsx:25-30`) is replaced by the row
reason in section A.

**Remembering the choice.** Same `localStorage` key as the own figure
(`fynfo:planner-expenses-override`, `use-expenses-override.ts:5`): absent means 12-month, `avg3`
means 3-month, a number means own figure.

- `avg3` stores no amount, so the figure follows new data.
- One key makes the three choices exclusive. Stored numbers keep working. Older code reads `avg3` as
  not a number and falls back to 12 months.
- Every headless consumer already reads this store, so they see the same basis as the screen. A
  server column would sync devices but needs a migration (open question 2).

**A low 3-month average may only mean expenses not yet imported.** `calcRecentAvgExpense` counts an
empty month as 0 (`salary-plan.ts:43-71`). Example: monthly totals 3,000, 3,000 and nothing gives
$2,000 against a 12-month $3,000, which would raise the investable amount by $1,000.

- **Decision:** the 3-month average is used only when all 3 full months have spending
  (`monthsWithSpend === 3`, a new field beside `monthsUsed`). Otherwise the plan uses the 12-month
  average, because the figure is published, and the collapsed row says "12-month average: N of the
  last 3 months have no expenses." The choice is kept. This covers the first days of a month before
  last month is imported.
- When used and at least `EXPENSE_TREND_STEADY_PCT` (5%) below the 12-month average, the open row
  adds "Check recent expenses are all imported."

**One resolver.** `resolvePlannerExpenses(choice, expenseRows, now)` in
`lib/planner-expenses.ts` returns `{ amount, basis: 'avg12' | 'avg3' | 'own', avg12, avg3,
monthsWithSpend }`. Consumers that take `override: number | null` get `amount` when `basis` is not
`avg12`, else null.

| Consumer                                          | Today                                                |
| ------------------------------------------------- | ---------------------------------------------------- |
| Planner screen                                    | `salary-planner.tsx:204-207`                         |
| `usePlannerValues` (Investing, Freedom, Overview) | `use-planner-values.ts:32,55-57,69`                  |
| Investable budgets, read once at mount            | `use-investable-budgets.ts:32,62-64`                 |
| Published surplus, planning view, portfolio view  | `use-publish-on-unlock.ts:79,95-113,172-182,284-285` |
| Household surplus                                 | `household-surplus-reporter.tsx:22-31`               |

The at-mount hook returns the stored choice at mount; the amount is still computed from loaded data.

**Freedom levers.** `PlannerValues.expensesOverridden` becomes `expenseBasis`. For `avg3` the drift is
measured against the 3-month figure (as for an own figure), so the same 3-month change is not applied
twice, and `formatLever` (`freedom-format.ts:62-74`) says "Your 12-month average is N% above the
3-month average the planner uses."

### C. Dividend settings move to Freedom

`freedom-card.tsx:198-206` is the only consumer, so the two fields go directly under
`DividendCoverageSection` on the Freedom tab, in a "Dividend allowance" disclosure that is there even
when no dividends are logged. The sentence "The two dividend settings are edited in your plan
settings." (`freedom-card.tsx:138-140`) is removed.

**No stale overwrite.** Visited Home tabs stay mounted (spec 237), and the planner saves its whole
form (`salary-planner.tsx:246-271`). So:

- The planner's state and autosave payload drop both dividend fields. `upsertPlannerSettings` already
  leaves omitted optional columns alone (`planner-actions.ts:147-176`).
- A new `saveDividendAllowance` action writes only `dividend_spend_threshold_pct` and
  `dividend_spend_share_pct`, following `saveFreedomAssumptions` (`planner-actions.ts:196-255`):
  same gates, update or insert with defaults, retry on `23505`, `false` when the columns are missing.
- Each editor owns its own columns, so neither can undo the other. On success the settings query is
  refreshed.
- The Freedom fields save on an explicit Save button, with "Could not save" + Retry.

### D. Autosave and failure

Unchanged behaviour: 800ms debounce, no save while amounts are hidden or across a hide
(`salary-planner.tsx:272-298`). "Could not save" + Retry (`role="alert"`) moves directly under the
headline so it shows whichever row is open. Retry sends what is on screen. The expenses choice is
saved in the browser at once and is not part of the autosave.

### E. Fixes (each checked against `origin/main`)

**Fix 1. "Savings $0.00 short".** `goalsFulfilled` needs each fund full (`salary-plan.ts:247-249`)
but the top-up and the message use the combined total (`:251-256,299-302`).

Example: take-home $4,800, expenses $2,000, insurance 5%, tithe 10%, targets $6,000 and $18,000,
savings $30,000, bonds $10,000.

- Today: $0 to savings, $2,080 investing, and "Savings $0.00 short of emergency + war chest".
- Fixed: $0 to savings and $2,080 investing as today; the headline is the normal investing state, and
  Safety funds says "Move $8,000 from savings to bonds to fill the war chest."

The combined-total maths stays. `derivePersonalSurplus` already counts a combined excess as spare
(`personal-surplus.ts:95`: $16,000 here), so the plan must not also set salary aside for the same gap.
Only the state changes: "safety short" is `R > 0`, and "$0 short" is never shown. No planner,
published, Freedom, household or scenario figure changes.

**Rounding in `safetyRelease`.** `planner-values.ts:150-153` takes
`Math.ceil(remaining / savingsAmt) + 1`. With take-home $4,800 and $3,000 remaining,
`savingsAmt = 4800 * ((3000 / 9) / 4800)` is 333.333..., `3000 / savingsAmt` is `9.000000000000002`,
and the release month is 11 instead of 10 (also for $6,000, $11,000 and $12,000). Subtract `1e-9`
before the ceiling. This is the one figure that changes: such a Freedom release moves one month
earlier.

**Fix 2. A new scenario differs from the live plan.** The screen passes no buffer or insurance percent to
scenarios (`salary-planner.tsx:600-612`), scenarios use flat 20% CPF, and the dialog says "fixed 5%
insurance" (`scenario-dialog.tsx:224-226`).

Example: salary $10,000, expenses $3,000, buffer 10%, insurance 3%, tithe 10%, funds full. Live:
CPF $1,600 (wage ceiling), investing $4,008. A new scenario today: CPF $2,000, investing $3,800.

- New scenarios use `model: 'allocation-cpf-v2'`. `inputs` gains optional `expenseBufferPct` and
  `insurancePctInput`; the screen passes both. CPF is not stored: it is computed with
  `calculateMonthlyCpfForPlanning` from the scenario's salary and the `capturedAt` month, so editing
  the salary stays correct.
- `scenarioPlan(payload)` in `lib/scenario-plan.ts` is the only computation: v2 as the live plan; v1
  exactly as today (flat CPF, 5% insurance, no buffer). The top-up rule is the same for both. Used by
  the dialog and `scenario-actions.ts:39`. Saved scenarios keep their results.
- `SCENARIO_SLICES` gains Buffer, shown when the amount is above 0. The dialog's freedom date for v2
  includes the buffer in spending.
- The dialog description states each model's rules. Buffer and insurance are shown there, not edited.
- Schema: `schemaVersion` stays 1. Accept both models in `schemas.ts:94-101`, `types.ts:80` and
  `export-validation.ts:169-195`. Payloads are encrypted, so no database change. An older build will
  reject a backup that holds a v2 scenario.

**Fix 3. The 9-month spread is unexplained.** `remaining / 9` is a bare number (`salary-plan.ts:257`).
Name it `SAFETY_TOP_UP_MONTHS = 9` in `constants.ts` and use it in the scenario description. The
Savings row says "A ninth of the $R still missing"; when take-home cannot cover a ninth, "All that is
left, towards $R missing". The figure is recalculated as balances rise, so the full-by date is stated
as holding only if the same amount keeps being set aside.

**Fix 4. A household scenario makes the whole backup unrestorable.** `scenarioInputsSchema` accepts
`householdMonthlyDeduction` and `householdReserve` (`schemas.ts:78-91`) and the screen sends the first
(`salary-planner.tsx:473-474,611`), but the export validator's strict object omits both
(`export-validation.ts:181-192`).

- Checked by running `parseExportJson` on envelopes of versions 3, 4 and 7 with one scenario each:
  without the field `ok`, with `householdMonthlyDeduction: 500` the **entire backup** is rejected, not
  only the scenario: "Saved planning scenarios contains unsupported or invalid fields. Check that
  domain in the original export; no records were changed."
- Export itself succeeds (it does not run the validator), so the owner learns of it only later: on
  opening the backup in the review (`export-review.tsx:106`), which then offers no restore. The
  server re-checks with the same function (`restore-actions.ts:41-42`, status `invalid`: "This backup
  could not be validated. Nothing was restored.").
- Add both fields to the export schema, with a round-trip test. Backups already made then validate
  without being re-exported.

### F. Accessibility and layout

- Openable rows are buttons with `aria-expanded` and `aria-controls`; the accessible name holds the
  name, reason and amount. Enter and Space toggle. Focus stays on the row; the panel is next in tab
  order. Non-openable rows are plain list items.
- Rows are a `ul`. Inputs have visible labels. Status text is not colour-only.
- 375px: name and reason stack on the left (wrapping, not truncated), amount on the right, inputs
  full width, no horizontal scroll, touch targets at least 40px.
- `lg` and up (about 1140px): the two columns of section A, left two thirds, right one third, top
  aligned, edges in line with the other Home tabs. Reading and tab order is plan, safety funds,
  what-if.
- Light and dark: theme tokens and `--cat-n` only.
- Hidden amounts: rows still open; inputs show empty and are disabled, radios, "Add a line" and
  "Remove" are disabled, and no figure appears in any name, label or title.

### G. Loading (specs 225, 226, 229, 230, 231, 234)

No new read, server action on load, or change to prefetch, hydration or unlock refetch. The tab keeps
`isSnapshotReady` and `QueryContent`; the skeleton in `salary-planner.tsx` and `PlanTabSkeleton`
follow the new two-column shape. The lazy donut chunk is no longer loaded.

### Files removed (consumers searched in `src/` and `test/`)

| File                         | Only consumers                                                                   |
| ---------------------------- | -------------------------------------------------------------------------------- |
| `planner-donut.tsx`          | `planner-flow.tsx`                                                               |
| `planner-donut-content.tsx`  | `planner-donut.tsx`                                                              |
| `planner-flow.tsx`           | `salary-planner.tsx`, its test                                                   |
| `planner-settings-sheet.tsx` | `salary-planner.tsx`, its test, the barrel (`index.ts:6-7`, no outside importer) |
| `planner-targets.tsx`        | `salary-planner.tsx`                                                             |
| `planner-expenses-field.tsx` | `salary-planner.tsx`, its test                                                   |

`planner-results*.tsx` and `planner-inputs.tsx` stay (scenario dialog). Recharts stays.

### Slices

One builder each, each green on its own. Order: 1, then 2 and 3 in parallel (no shared file), then 4.
A file listed in two slices is only ever touched by them one after the other.
Slice 1 starts only after spec 252 slice 1b is on `main`: both edit
`profile/lib/export-validation.ts`.
Slice 2 keeps the screen compiling: `useExpensesOverride` stays (number or null) beside a new
`useExpensesChoice`, and `buildPlannerValues` takes `expenseBasis` as optional (`own` when an
override is given, else `avg12`). Slice 4 removes the old hook if nothing else uses it.

| #   | Slice                                                      | Files                                                                                                                                                                                                                                                                                                                                                                   |
| --- | ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Maths fixes 1-4                                            | `lib/salary-plan.ts`, `lib/planner-values.ts`, `lib/scenario-plan.ts`, `constants.ts`, `schemas.ts`, `types.ts`, `actions/scenario-actions.ts`, `scenario-dialog.tsx`, `planning-scenarios.tsx` (model v2), `salary-planner.tsx` (the two scenario inputs only), `profile/lib/export-validation.ts`                                                                     |
| 2   | Expenses basis, headless (section B)                       | new `lib/planner-expenses.ts`, `hooks/use-expenses-override.ts`, `lib/salary-plan.ts` (`monthsWithSpend`), `lib/planner-values.ts`, `hooks/use-planner-values.ts`, `hooks/use-investable-budgets.ts`, `hooks/use-freedom-inputs.ts`, `freedom-format.ts`, `freedom-card.tsx` (lever argument), `index.ts`, `household-surplus-reporter.tsx`, `use-publish-on-unlock.ts` |
| 3   | New screen pieces, not yet used                            | new files only: `lib/safety-funds.ts` (the move amount), `planner-headline.tsx`, `planner-split-bar.tsx`, `planner-lines.tsx`, `planner-safety-funds.tsx`, `planner-expenses-choice.tsx` and their tests                                                                                                                                                                |
| 4   | Wire the screen, move dividend settings (sections A, C, D) | `salary-planner.tsx`, `planning-scenarios.tsx` (what-if wording), `monthly-plan-tab.tsx` / `planner-reads.tsx` (skeleton), `actions/planner-actions.ts`, new dividend settings component and hook, `freedom-card.tsx`, `index.ts`, removed files, `salary/lib/income-aggregates.ts` and `salary/index.ts`                                                               |

### Tests

- Slice 1: `planner-values.test.ts` (the $3,000 rounding case gives month 10), `scenario-schemas`,
  `scenario-actions`, `planning-scenarios`, `export-validation`, `restore` (v1, v2, household
  inputs). A v1 fixture gives identical figures before and after.
- Slice 2: new resolver tests (fallback, empty month, stored number, `avg3`), `use-planner-values`,
  `investable`, `publish-on-unlock`, `publish-views`, `freedom-inputs`, `freedom-format`.
- Slice 3: headline states (including covered-but-one-short, never "$0 short"), bar (over and
  hidden), rows (open, add, remove, focus, trend reasons, "Use M%"), safety funds (move amount both
  ways, covered and short), expenses choice.
- Slice 4: replace `planner-flow`, `planner-expenses-field` and `planner-settings-sheet` tests; update
  `monthly-plan-workflows`, `planner-amendment-ui`, `planner-household-ui`,
  `planner-household-masking`, `planner-multi-income`, `planner-shared-settings`,
  `planner-spec-193-ui`, `failed-reads`, `privacy/planner-debounce-visibility`,
  `privacy/planner-state-line-visibility`, `privacy/asset-visibility`, `freedom-card`, `home-tabs`.
  Add: saving on Freedom then editing the planner keeps the dividend values.

## Out of scope

- Moving money between funds, or changing the top-up, surplus or reserve maths.
- Syncing the expenses choice across devices.
- Editing buffer or insurance inside a what-if; household budgets in the scenario freedom date.
- Changing the Investing, Overview or Income screens.
- Any migration, new dependency or new read.

## Acceptance

- [ ] `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test:ci` and `pnpm build` green.
- [ ] Each headline state in the table renders as written; hidden amounts leave no digit from the
      plan in the card's text, input values or accessible names.
- [ ] Fix 1 example: $2,080 investing, no "short" text, "Move $8,000 from savings to bonds to fill
      the war chest."; with savings $10,000 and bonds $8,000 the hint and the Savings row agree on
      $6,000.
- [ ] $3,000 remaining on $4,800 take-home gives release month 10.
- [ ] A saved v1 scenario shows the same figures as before; a new v2 one equals the live plan for the
      same inputs (the fix 2 example: $4,008).
- [ ] A backup holding v1, v2 and household scenarios passes validation and restores.
- [ ] With `avg3` chosen, the screen, `usePlannerValues` and the published budgets use the same
      figure; with an empty recent month all three use the 12-month average.
- [ ] Saving the dividend settings, then changing a planner line, keeps both.
- [ ] Every line can be added, edited and removed by keyboard alone, with focus as described.
- [ ] Manual at 375px (stacked) and about 1140px (two columns, full tab width, in line with the
      other Home tabs), light and dark: no horizontal scroll, nothing clipped.
- [ ] A non-steady trend shows in the collapsed Expenses row, masked when amounts are hidden.
- [ ] Manual: a screen reader announces row name, reason, amount and expanded state.
- [ ] Home loads with the same server reads as before.
- [ ] Spec hash matches at impl PR time.

## Risk & reversibility

- **Blast radius**: the Monthly plan screen; the investable amount published to other apps changes
  only when the 3-month basis is chosen; a Freedom release can move one month earlier (rounding).
- **Reversibility**: a git revert, no migration. After a revert, any v2 scenario saved meanwhile
  fails the old schema (delete it, or keep slice 1), and a stored `avg3` reads as the 12-month
  average.
- **Backout plan**: revert slice 4 to restore the old screen; slices 1 and 2 can stay.

## Open questions

- [x] Q1: With one fund over target and the other short, which maths? **Recommended: combined total
      (as today)**, plus the "move $X" line: the excess is already counted as spare, and no figure
      changes. Alternative: sum each fund's own gap, so the war chest fills without a move. Its cost:
      salary is diverted from investing while the app still calls the excess spare ($889 a month and
      $16,000 spare in the fix 1 example), the published and Freedom figures change, and saved
      scenarios need the old rule kept beside the new one. — Owner: Clarence — A: Clarence,
      2027-01-01: combined total as today, plus the "move $X" line.
- [x] Q2: Is the expenses choice per browser enough? Recommended: yes, like the own figure. Syncing
      needs a migration. Until then a phone and a laptop can publish different investable amounts. —
      Owner: Clarence — A: Clarence, 2027-01-01: yes, per browser.

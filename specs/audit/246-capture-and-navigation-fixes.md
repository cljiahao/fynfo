---
id: audit-246
slug: capture-and-navigation-fixes
area: audit
status: shipped # owner-authorized audit record (CONSTITUTION §7.4); findings not owner-reviewed
author: Claude
created: 2026-12-27
approved:
shipped: 2026-12-27
impl_pr: 'direct to main, 54a4c798'
constitution_satisfies: ['§2.1', '§2.6', '§4.1', '§4.2', '§7.4']
constitution_overrides: []
---

# Capture and navigation fixes, 2026-12-27

## Request and scope

On 2026-12-27 Clarence reported "i press view in spending but it doesnt bring me to the row. also the row now is ugly" and then said "look thru more and fix all lease."

That authorizes an audit and remediation under CONSTITUTION §7.4 and AGENTS §1.5: ordinary code and tests for the fixes below. No migration, new dependency, crypto change or governance edit is in scope. Approval of the individual findings is not claimed.

## Slice 1: the Transactions table (built)

Affected paths: `src/features/expenses/components/{expense-table,editable-expense-row,expense-quick-add,expense-entry}.tsx`, `src/features/expenses/lib/expense-table.ts`, `src/app/dashboard/spending/{spending-views.ts,spending-view.tsx}`, `src/features/search/lib/record-search.ts`, `src/lib/constants/routes.ts`, and their tests.

| Finding                                                                                   | Change                                                                                                                                         |
| ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Spending cannot be opened at one expense.                                                 | `?expense=<id>` opens Transactions, clears the filters hiding the row, turns to its page, scrolls, focuses and highlights it, then is dropped. |
| Expense search results open Spending at its default view; some labels name another place. | Results link to the exact row. Labels read Open expense, Open Income, Open Investments and Open Dividends.                                     |
| Row amounts show `2.5` for S$2.50.                                                        | Two decimals at rest; typed text is left alone while the box has focus.                                                                        |
| The Captured chip makes a captured row taller.                                            | An icon beside the item, named Captured.                                                                                                       |
| Deleting a saved expense is immediate.                                                    | It asks first, naming the expense and its split.                                                                                               |
| A save that falls outside the filters can vanish without a word.                          | The toast says so and offers Show.                                                                                                             |
| A failed quick-add loses the typed values.                                                | They return if the form is still untouched.                                                                                                    |

A failed multi-row paste is unchanged: its values were never typed into the form, and the toast reports how many rows were unconfirmed.

### Acceptance checks

- Opening `?expense=<id>` reaches a row that is filtered out or on a later page, including a second time; a malformed id is ignored; a missing one is reported only after a refetch.
- Leaving an unchanged row writes nothing.
- Delete writes nothing until confirmed; an unsaved draft is dropped without asking.
- No amount appears while amounts are hidden.
- `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test:ci` and `pnpm build` pass.

### Acceptance results

- Built in the slice's commit. The full gates run once on the final commit of this audit: see Shipped.

### Rollback

Revert the slice's commit. No stored data changes shape.

## Slice 2: links, confirmations and the chart (built)

| Finding                                                        | Change                                                                                                   |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Capture page links do not open the exact row.                  | After a save they open that row. A duplicate keeps the plain link: the server names no existing expense. |
| Discard and Discard all of pending captures act at once.       | Both ask first.                                                                                          |
| Pending taps show no SGD sign, a raw date and unmasked amount. | SGD amounts, masked while hidden, and dates as `27 Dec`.                                                 |
| Delete of an unmatched capture in import review acts at once.  | It asks first and says the expense is deleted.                                                           |
| Household budget Remove acts at once.                          | It asks first, naming the budget.                                                                        |
| "Add a salary record" does not open the add form.              | It opens the Income page with the form.                                                                  |
| The snapshot search result does not open on the History view.  | It opens the edit dialog over History.                                                                   |
| The "Avg" chart label is hard to read over the last bar.       | The label sits above the plot beside a dashed key, clear of every bar.                                   |

Every pending capture holds an SGD amount, including a foreign tap, whose SGD amount is typed before it can be queued.

Affected paths: `src/features/expenses/components/{capture-confirm,capture-queue-panel,expense-chart-content}.tsx`, `src/features/import-review/components/unmatched-captures.tsx`, `src/features/household/components/budget-field.tsx`, `src/features/assets/components/salary-planner.tsx`, `src/features/search/lib/record-search.ts`, `src/lib/constants/routes.ts`, `src/app/dashboard/income/income-views.ts`, and their tests.

### Acceptance results

- Targeted tests cover each change above and pass.
- `pnpm format:check`, `pnpm lint` and `pnpm typecheck` pass.
- `pnpm test:ci`, `pnpm build` and the browser check ran on the final commit: see Shipped.

### Rollback

Revert the slice's commit. No stored data changes shape.

## Shipped

Live on 2026-12-27 in `54a4c798`; the production deploy succeeded.

- `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test:ci` (425 files, 5414 tests) and `pnpm build` passed on `54a4c798`.
- Browser pass at 375, 768 and 1440px on synthetic data.
- Unverified: a real iPhone (safe area, keyboard) and a landscape notch.

## Moved to spec 247

Spec 247 replaces the tap card with a notification bell and redesigns the navbar, so these findings are not built here:

- Tap card links do not open the exact row.
- The saved list and the reset notice cannot be dismissed.
- Remove on the card deletes the expense without saying so or asking.
- Discard of a held tap acts at once.
- The navbar does not mark Spending active on `/dashboard/expenses/*`.

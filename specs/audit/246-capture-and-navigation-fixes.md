---
id: audit-246
slug: capture-and-navigation-fixes
area: audit
status: draft # owner-authorized audit record (CONSTITUTION §7.4); findings not owner-reviewed
author: Claude
created: 2026-12-27
approved:
shipped:
impl_pr:
constitution_satisfies: ['§2.1', '§2.6', '§4.1', '§4.2', '§7.4']
constitution_overrides: []
---

# Capture and navigation fixes, 2026-12-27

## Request and scope

On 2026-12-27 Clarence reported "i press view in spending but it doesnt bring me to the row. also the row now is ugly" and then said "look thru more and fix all lease."

That authorizes an audit and remediation under CONSTITUTION §7.4 and AGENTS §1.5: ordinary code and tests for the fixes below. No migration, new dependency, crypto change or governance edit is in scope. Approval of the individual findings is not claimed.

## Slice 1: the Transactions table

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

### Rollback

Revert the slice's commit. No stored data changes shape.

## Slice 2: capture card and elsewhere (not built yet)

| Finding                                                                             | Likely paths                                                                 |
| ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Capture card links do not open the exact row.                                       | `src/features/expenses/components/{capture-inbox,capture-queue-panel}.tsx`   |
| The saved list and the reset notice cannot be dismissed.                            | `src/features/expenses/components/capture-inbox.tsx`, `use-capture-inbox.ts` |
| Remove on the card deletes the expense without saying so or asking.                 | `src/features/expenses/components/capture-inbox.tsx`                         |
| Discard, Discard all and Delete of unmatched captures in import review act at once. | `capture-queue-panel.tsx`, `src/features/import-review/components`           |
| Pending taps do not show SGD or friendly dates.                                     | `src/features/expenses/components`                                           |
| Capture page links do not open the exact row.                                       | `src/features/expenses/components/capture-confirm.tsx`                       |
| Household budget Remove acts at once.                                               | `src/features/household/components/budget-field.tsx`                         |
| Salary planner "Add a salary record" does not open the add form.                    | `src/features/assets/components/salary-planner.tsx`                          |
| The navbar does not mark Spending active on `/dashboard/expenses/*`.                | `src/components/layout/dashboard-navbar.tsx`                                 |
| The snapshot search result does not open on the History tab.                        | `src/features/search/lib/record-search.ts`                                   |
| The "Avg" label on the Monthly Expenses chart is hard to read over the last bar.    | `src/features/expenses/components/expense-chart-content.tsx`                 |

Acceptance checks and rollback for slice 2 are the same gates and a commit revert.

---
id: '244'
slug: one-table-design
area: feature
status: shipped
author: Claude Code
created: 2026-12-26
approved: 2026-12-26
shipped: 2026-12-27
impl_pr: 'direct to main, e069f40c'
supersedes: # none; replaces one decision of spec 235c (rules edit in place, not in a dialog)
constitution_satisfies:
  - '§2.4'
  - '§2.5'
  - '§2.6'
  - '§2.7'
  - '§3.2'
  - '§3.4'
  - '§4.1'
  - '§4.2'
  - '§4.3'
  - '§4.4'
constitution_overrides: []
---

# Spec 244: One table design

## What changes on screen

- Every table looks the same: the same grey header row, spacing, thin rounded box, small heading above
  and page controls below.
- Words sit on the left, numbers on the right and line up digit under digit. Nothing is centred.
- Months read `Dec 2026`, not `2026-12`.
- Edit is a pencil and delete is a bin, everywhere. Rules loses its `Edit` and `Delete` word buttons.
- Editing a rule opens a pop-up box, like trades and salary already do.
- Transactions keeps its always-open boxes, with fainter borders.
- Spending, pay, trades, payouts and stock tables show cents. Monthly balances, the monthly plan and
  forecasts show whole dollars.
- Monthly balances, Salary History and Trades lose the outer card around the table.

Three choices for you are under Open questions.

## Problem

Owner, 2026-12-26: "why are there so many differnet table designs?" Tables were built one at a time.
Headers are centred, left or bold; cells are centred or right-aligned; two tables draw their own sort
headers that cannot be used from a keyboard; some sit in a titled card, some in a bare box, some in
neither; edit is an icon in most places and a word in Rules; months and cents follow no stated rule.
The owner's design rule is "simple sleek clean and minimalist".

## Constitution check

- Satisfies: `§2.4` (no page gains a data fetch), `§2.6` and `§2.7` (new widgets are named exports
  from `@/components/widgets`; features are still imported through their barrels), `§3.2` (no inline
  styles, no hand-installed primitive; the existing `ui/table.tsx` is restyled), `§3.4` (file names),
  `§4.1`, `§4.3`, `§4.4` (gates, no suppressions), `§4.2` (tests below).
- `§2.5`: **no new `'use client'`**. `TableFrame` and `RowActions` hold no state and carry no
  directive; `RowActions` is rendered only by components that are already client components.
  `sortable-header.tsx` and `pagination-controls.tsx` are client files today. The rules dialog lives
  inside `merchant-rule-manager.tsx`, already on the client.
- Overrides: none. No `HARD` rule changes, no encryption, data, action or API change.
- No new dependency, no migration, no protected file.

## Solution shape

### The shared look (defined once)

- `src/components/ui/table.tsx`: header row muted background with small medium-weight muted labels;
  one cell padding; thin row dividers; row hover only in body rows. Callers stop overriding these.
- `src/components/widgets/table-frame.tsx` (new), `TableFrame`: optional small heading, optional
  one-line note, optional action or toolbar, one thin rounded border around the table, footer slot
  for page controls. A `flush` option drops the border inside an accordion that already has one.
- `src/components/widgets/data-table.tsx`: `align: 'right'` also gives tabular figures; an actions
  column has a screen-reader-only header.
- `src/components/widgets/sortable-header.tsx`: follows the column's alignment (left by default,
  right for numbers); keeps the real button and `aria-sort`.
- `src/components/widgets/row-actions.tsx` (new), `RowActions`: pencil then bin, same size and
  colour, names passed in, `disabled` passed through.
- `src/components/widgets/pagination-controls.tsx`: same controls and behaviour; 44px on touch.
- Touch targets: pencil, bin, sort buttons and page controls are at least 44px on a coarse pointer
  (`pointer-coarse:size-11` / `pointer-coarse:min-h-11`, already used in Household).

### One set of rules

- Text and dates left; amounts, counts and percentages right with `tabular-nums`. Inputs holding a
  number are right-aligned.
- Months use `formatRecordedMonth` (`src/lib/utils/month.ts`). Days use `dd MMM yyyy`. Stored ids,
  URLs, sort order and filter values keep their raw form.
- When cents show (spec 241 sets no rule, so this spec does):
  - **Cents**: single payments and stocks. Transactions, splits, comparison records, pay, trades,
    payouts, yield, holdings and market allocation, in SGD or USD.
  - **Whole dollars** (SGD): monthly balances, the monthly investment plan and forecasts.
- Only the helpers in `src/lib/utils/currency.ts` are used: `formatSGD`, `formatSGDWhole`,
  `formatCurrency` and those spec 241 adds (`formatAmount`, `formatSGDCode`, `formatSGDCents`). This
  spec adds none. Amount parsing belongs to specs 240 and 241.
- A missing value is `—`.

### Every table

Paths are under `src/features/`. "Edit today" is what exists now; no table gains an edit or delete.

| Table                                                                             | What differs today                                                                                                                         | Target                                                                                                                       | Edit today, then after                                                       |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Monthly balances, `assets/components/snapshot-table.tsx`                          | titled card with description (217-220); all figures centred (230-303); raw `2026-12` (243, 288); two copies for wide and narrow (224, 269) | frame, right-aligned, `Dec 2026` (also in the delete question and toast), whole dollars, `RowActions`; keep both column sets | pencil opens dialog, bin confirms. Unchanged                                 |
| Salary History, `salary/components/salary-table.tsx`                              | titled card with description (155); centred figures (179-234); raw month (199-213); centred expanded lines (250)                           | frame, right-aligned, `Dec 2026`, cents; expanded line label left, amount under Total                                        | pencil opens dialog, bin confirms. Unchanged                                 |
| Trades, `equity/components/trade-table.tsx`                                       | titled card (118); every column after Date centred (138-190); visible "Actions" header                                                     | frame; keep the currency sentence as the note; text left, numbers right                                                      | pencil opens dialog, bin confirms. Unchanged                                 |
| Distributions, `equity/components/dividend-table.tsx`                             | bare table with no frame (108); own action buttons (37-58)                                                                                 | frame, `RowActions`                                                                                                          | pencil opens dialog, bin confirms. Unchanged                                 |
| Yield on cost, `equity/components/yield-on-cost-table.tsx`                        | hand-built sort header with no keyboard access (136); heading drawn by `distributions-section.tsx`                                         | `SortableHeader` and frame                                                                                                   | none                                                                         |
| Holdings (SG, US), `equity/components/holdings-table.tsx`                         | every number centred (61-91); table inside an accordion (157)                                                                              | right-aligned, flush frame, cents as today                                                                                   | none                                                                         |
| Market allocation (SG, US), `assets/components/market-allocation-table.tsx`       | hand-built sort headers with no keyboard access (155-181); centred figures and input (235-295)                                             | `SortableHeader`, right-aligned, cents as today, flush frame, faint input border                                             | `%` box in the row. Stays (question 1)                                       |
| Monthly investment, `assets/components/monthly-investment-table.tsx`              | centred Ratio (65, 73-103); shows cents (91, 105)                                                                                          | right-aligned, whole dollars, faint input border                                                                             | `%` box in the row. Stays (question 1)                                       |
| Year by year, `assets/components/freedom-card.tsx`                                | bare table under its own heading (266)                                                                                                     | frame with that heading; already whole dollars                                                                               | none                                                                         |
| Rules (Rules tab), `merchant-rules/components/rule-table.tsx`                     | own bordered box (114); header override (117); `Edit` and `Delete` word buttons (150-170)                                                  | frame, `RowActions`; phone cards and Sort select stay                                                                        | editor replaces the list (`merchant-rule-manager.tsx:354`). Becomes a dialog |
| Transactions, `expenses/components/expense-table.tsx`, `editable-expense-row.tsx` | own box (223); bold centred headers (235-275)                                                                                              | shared header and frame, Date to Info left, Amount right, faint control borders, same bin                                    | boxes in the row, autosave. Stays. Delete stays immediate, as today          |
| Comparison source records, `expenses/components/expense-anomaly-review.tsx`       | bold headers with no side padding (84-96); raw ISO date (105); raw months nearby (145, 174, 206)                                           | shared header and frame, `dd MMM yyyy`, `Dec 2026`                                                                           | none                                                                         |
| Split people, `expenses/components/split-dialog.tsx`                              | own box and header override (238-251)                                                                                                      | shared header and frame, Owes right, same bin                                                                                | boxes inside a dialog. Stays                                                 |
| Scan distributions, `equity/components/dividend-scan-dialog.tsx`                  | bare table (239); raw ISO ex-date                                                                                                          | shared header and frame, `dd MMM yyyy`                                                                                       | tick and amount boxes inside a dialog. Stays                                 |

Lists that are not tables stay as they are: the Journal timeline, the review's contributing records,
the import dialog's rule list, import cards and household lists.

A later spec (245) may change the salary table's columns and the dividend tables' layout. This spec
gives them the shared look only and keeps their columns.

Line numbers are at `c6d36f5`; specs 240 to 243 will move some.

### Rules edit dialog

- Only `layout="page"` changes. `layout="dialog"` (the import dialog) keeps its inline editor, so no
  dialog opens over a dialog.
- `New rule` and the pencil open the same dialog, titled `New rule` or `Edit rule`, scrollable at
  375px, with spec 242's info button beside the title.
- This reverses spec 235c, which rejected a dialog because the recovery buttons would sit behind it.
  So while the dialog is open, the status and error text and `Load rules again`, `Check saved rules`
  and `Reload latest rules` render **inside** it. With it closed they stay on the page, for delete.
- Closing with Escape, the close button or an outside tap asks "Discard the unsaved rule draft?" only
  where Cancel asks it today, including spec 242's untouched-rule case. A save in progress blocks
  closing.
- Hiding amounts closes the dialog and keeps the draft, which returns when amounts are shown.
- Focus returns to the pencil or `New rule`. The list keeps its page, filters and sort.
- Delete keeps its current confirmation question.

### Transactions

Only looks change: control borders at half strength, with the current focus ring untouched. Column
order, autosave, sorting, filters, 25-row paging, Reuse, Cancel and the phone card grid stay.

### Keep unchanged everywhere

Sorting and default order, filters, page sizes, salary row expansion and its "Salary changed" badge,
masking and each table's current disabled-or-message behaviour while amounts are hidden, the "Refresh
balances" recovery under a balance's actions, empty states, accordion open state, keyboard names, and
no sideways page scroll at 375px (a wide table scrolls inside its own frame).

### Build order and slices

Build order: **240, then 241's shared helpers, then 242, 243, 244.** Other slices of 241 edit some of
the same files, so they must not run at the same time as 244. Rebase first and recheck the table
above: if 243 removes or moves a table, follow 243 and drop the row.

Slice 1 goes first. Slices 2 to 6 share no file and can run in parallel. One builder each.

| Slice                  | Files                                                                                                                                                                                                                                                              |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1. Shared              | `src/components/ui/table.tsx`, `src/components/widgets/{table-frame,row-actions,data-table,sortable-header,pagination-controls}.tsx`, `widgets/index.ts`, `test/components/data-table.test.tsx`, `test/components/widgets/*`. Every existing caller still compiles |
| 2. Balances and salary | `assets/components/snapshot-table.tsx`, `salary/components/salary-table.tsx`, their tests                                                                                                                                                                          |
| 3. Equity              | `equity/components/{trade-table,holdings-table,dividend-table,yield-on-cost-table,distributions-section,dividend-scan-dialog}.tsx`, their tests                                                                                                                    |
| 4. Planning            | `assets/components/{market-allocation-table,monthly-investment-table,freedom-card}.tsx`, their tests                                                                                                                                                               |
| 5. Rules               | `merchant-rules/components/{rule-table,merchant-rule-manager}.tsx`, their tests                                                                                                                                                                                    |
| 6. Expenses            | `expenses/components/{expense-table,editable-expense-row,expense-anomaly-review,split-dialog}.tsx`, their tests                                                                                                                                                    |

## Out of scope

- Charts, summary cards, the Home Overview, the Spending overview tab and the text above the
  Investments figures (spec 243).
- Spec 242's six faults and the trade form. Amount parsing and typed input (specs 240, 241).
- Changing which columns the salary or dividend tables show (spec 245, if written).
- New edit, delete, sort, filter, paging or undo. Changing the edit forms' fields.
- Lists that are not tables, and the marketing page.

## Acceptance

- [ ] `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test:ci`, `pnpm build` green
- [ ] Every table in the list uses the shared header and cell styles; none overrides header
      background, weight, padding or centring
- [ ] No `text-center` on a table header or cell, except a tick box in the split and scan dialogs
- [ ] No column header sorts without being a button
- [ ] Months show as `Dec 2026` in monthly balances, salary and the comparison, including delete
      questions, toasts and row button names
- [ ] Cents follow the rule, using only the helpers named above; no formatter added
- [ ] Tests: `TableFrame` heading, note, footer and flush; `RowActions` names, disabled and clicks;
      right alignment gives tabular figures; sort headers set `aria-sort` and work by keyboard
- [ ] Tests: rules dialog opens for new and edit, saves, asks before discarding, blocks closing while
      saving, shows each recovery button inside, keeps page and filters, and masks while hidden;
      `layout="dialog"` still edits inline
- [ ] Existing tests for sorting, filters, paging, salary expansion, autosave, delete confirmation and
      masking pass, changed only for new wording, amounts and dates
- [ ] Browser, local seed data, each cell below checked and reported
- [ ] Spec hash matches at impl time

| Screen                                           | 375 light | 375 dark | 1280 light | 1280 dark | Amounts hidden |
| ------------------------------------------------ | --------- | -------- | ---------- | --------- | -------------- |
| Wealth: Monthly balances                         | [ ]       | [ ]      | [ ]        | [ ]       | [ ]            |
| Wealth: Holdings and Trades                      | [ ]       | [ ]      | [ ]        | [ ]       | [ ]            |
| Wealth: Dividends, yield, scan dialog            | [ ]       | [ ]      | [ ]        | [ ]       | [ ]            |
| Investment breakdown: allocation, monthly        | [ ]       | [ ]      | [ ]        | [ ]       | [ ]            |
| Freedom: year by year                            | [ ]       | [ ]      | [ ]        | [ ]       | [ ]            |
| Income: Salary History, expanded row             | [ ]       | [ ]      | [ ]        | [ ]       | [ ]            |
| Spending: Transactions, split dialog, comparison | [ ]       | [ ]      | [ ]        | [ ]       | [ ]            |
| Spending: Rules and edit dialog                  | [ ]       | [ ]      | [ ]        | [ ]       | [ ]            |

On every row also check: no sideways page scroll, touch targets at 375px, Tab and Enter reach sort,
pencil, bin and pager, and dialogs return focus.

## Risk & reversibility

- **Blast radius**: the look of every table. The main behaviour risk is the rules editor, where a
  lost recovery button would strand a conflicting or unconfirmed save. `ui/table.tsx` changes reach
  every caller at once, including between slice 1 and the later slices.
- **Reversibility**: a `git revert` per slice. No data or schema change. Revert slice 1 last.
- **Backout plan**: revert the faulty slice; the others stand alone.

## Open questions

Recommended answers are given; approving the spec accepts them unless you say otherwise. The owner
approved on 2026-12-26 ("Approve all three"), which accepts all three, with Transactions keeping its
boxes with fainter borders as written above.

- [x] Q1: The two investment tables have small `%` boxes you type into, and the figures beside them
      change as you type. Keep those boxes? Recommended: yes. A pencil and pop-up would hide the
      figures you are adjusting. — Owner: Clarence — A: Recommended: yes, the boxes stay. (accepted with approval, 2026-12-26)
- [x] Q2: Cents for single payments and stock tables; whole dollars for monthly balances, the monthly
      plan and forecasts? Recommended: yes. Only the monthly investment table changes (it loses its
      cents). — Owner: Clarence — A: Recommended: yes, as recommended. (accepted with approval, 2026-12-26)
- [x] Q3: Take the outer card off Monthly balances, Salary History and Trades, leaving a small heading
      over one thin box, and drop the lines "Every month recorded" and "All monthly income records"?
      Recommended: yes. — Owner: Clarence — A: Recommended: yes, the outer cards and those lines go. (accepted with approval, 2026-12-26)

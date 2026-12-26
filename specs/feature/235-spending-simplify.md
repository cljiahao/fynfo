---
id: '235'
slug: spending-simplify
area: feature
status: shipped
author: Claude Code
created: 2026-12-24
approved: 2026-12-24
shipped: 2026-12-26
impl_pr: 'direct to main, ad9fed9'
supersedes: # none; reverses spec 228 Q4 (Apple Pay setup under Spending > Rules)
constitution_satisfies:
  - '§1.1'
  - '§2.1'
  - '§2.2'
  - '§2.4'
  - '§2.6'
  - '§2.7'
  - '§3.2'
  - '§3.4'
  - '§4.1'
constitution_overrides: # SOFT only; HARD requires governance/ spec first
  - section: '§2.5'
    reason: 'The Spending page is already a client view (query hooks, tab state). New controls live inside it and add no new client boundary at page level.'
---

# Spec 235: Spending page simplification

## Problem

Owner review, 2026-12-24. The Overview gives a six-row list as much width as a twelve-month chart. The Transactions toolbar is one left-packed line that mixes search, filters and Add Row, and lists transfers and card repayments that are not spending. The Rules tab opens with an empty strip, spreads three controls over three lines and pages with bare Previous/Next buttons. Apple Pay capture, a way to add expenses, is hidden at the bottom of Rules.

## Constitution check

- Satisfies: `§1.1`, `§2.1` (no encryption change; search and filters run on rows already decrypted in the browser), `§2.2` (no new mutation), `§2.4`, `§2.6`, `§2.7`, `§3.2` (no new dependency), `§3.4`, `§4.1`.
- Overrides: `§2.5` SOFT, see frontmatter. No `HARD` rule is touched.
- Reverses spec 228 Q4, which put Apple Pay setup in Spending > Rules.

## Findings (at `d55dc7c`)

- Spending Overview uses `lg:grid-cols-2` (`src/app/dashboard/spending/spending-view.tsx`). Wealth Overview, the other chart-plus-info page, uses `lg:grid-cols-3` with the chart spanning two.
- `ExpenseTable` starts with `showNonSpending = true`. Transfers and card repayments never count in spending totals (`isSpendingRecord`, `src/features/expenses/lib/utils.ts`), but they must stay reachable: the row's Kind control is the only way to correct a purchase wrongly marked as a transfer.
- Search matches item, info and category as one phrase. It ignores amounts, people and word order.
- The empty strip in Rules is `border-t pt-4` on `MerchantRuleManager`, meant for its other home, the import dialog. Paging is hand-built although `PaginationControls` exists.
- `SortableHeader` is private to expenses, typed to expense columns, and sorts on a `<th>` click with no keyboard access.

## Solution shape

### 235a. Overview split and Apple Pay

- Chart two thirds, Who Owes You one third from `lg` up; stacked below. Same ratio as Wealth Overview, so there is one shared split. With nobody owing, the chart keeps full width as today. The loading skeleton uses the same ratio.
- Three quarters to one quarter was considered: at the site's maximum width a quarter card leaves about 220px for name, amount and chevron, too tight for a long name or a large amount.
- `Add expense` menu becomes: Manual, Import statement, Set up Apple Pay. The third item opens a sheet (`?setup=apple-pay`) with one intro sentence, the existing `CaptureKeysManager` to create the key, then the existing steps shown open, not behind a disclosure. `CaptureShortcutHelp` is also used by the capture confirm page, where it stays collapsed. It gains two props: open by default, and whether the key step points to Settings (confirm page) or to the key card above it (sheet).
- **A new key is shown once**, so while it is showing the sheet ignores Escape, outside taps and its close button until the owner presses Done on the key card. `CaptureKeysManager` gains an optional callback that reports when a key is showing; Settings does not use it.
- `spendingHref` gains `setup`, and tab, add and review changes keep it as they keep `add` today. The page composes the two features; neither imports the other.
- `ApplePaySetup` leaves the Rules tab and becomes the content of the sheet. Settings > Advanced keeps the key card, because that is where a key is revoked.
- The captured-expenses banner and the saved-taps note do not change.

### 235b. Transactions toolbar

- Desktop: search takes the free width, then Category, Month and Filters; `Add row` sits flush right. Phone: search on its own row; Category, Month and Filters on the next; `Add row` full width below. No sideways page scroll at 375px.
- Search: every typed word must match, in any order, across item, info, category label, kind label, split people and amount (`12.5` finds 12.50). A clear button appears when there is text. The leading icon keeps its place.
- Amounts match as part of the two-decimal text without commas, so `12` also finds 112.00. The Category filter and the table's Type column are the same field; the column header becomes Category.
- While amounts are hidden the search is not applied at all, so results cannot reveal a match.
- Month: All time, then each month that has any record, hidden kinds included, newest first.
- Filters popover: Split (All, Self, Shared) and Show (Spending, Transfers and repayments, Everything). The button shows a count when either differs from its default. `Clear filters` resets all of them and the search.
- **Transfers and repayments are hidden by default** and the checkbox is removed. Show brings them back. Refunds stay visible because they reduce spending.
- Two safety nets, so a hidden row never looks lost: saving a row as Transfer or Card repayment while they are hidden shows a toast saying it moved out of the list, with a `Show` action that switches to Everything; and a search with matches only among hidden rows says how many, with a `Show` button.
- Saving is optimistic, so a row changed to a hidden kind stays in place until its save succeeds, and stays with its typed values if the save fails.
- `SortableHeader` moves to `src/components/widgets/`, becomes generic over the sort key, renders a real button and sets `aria-sort`.

### 235c. Merchant rules table

- `MerchantRuleManager` gains `layout`: `page` for the Rules tab, `dialog` for the import dialog and `MerchantRulesButton`. Every change below is for `page` only. `dialog` keeps today's separator, toolbar, list and 10-a-page paging. The empty status line is not rendered when there is no message.
- One toolbar row: search, Bank, Category, Status, an info button, then `New rule` flush right. The info button opens a popover with today's matching and limits text. It is a real button named "Rule matching and limits" and works by tap and keyboard.
- Desktop table: Rule, Matches (mode and text), Fills in (item and category), Bank, Status, actions. Rule, Matches, Bank, Category and Status sort; default is Rule, A to Z. Phone: one card per rule with the same facts, and a Sort select because there are no headers.
- Search uses the same every-word rule across rule name, matching words, item and category label.
- `PaginationControls` replaces the hand-built paging, 25 a page, sizes 10, 25, 50. Any search, filter or sort change returns to page one.
- Create and edit replace the list in place, as today, and closing the editor returns to the same page, filters and sort. A dialog was rejected: the recovery buttons for conflicts and unconfirmed saves would sit behind it.
- Pure filter and sort logic goes in `src/features/merchant-rules/lib/rule-table.ts`.

## Amendment 1 (approved 2026-12-24)

Origin: owner, 2026-12-24. Apple Pay capture appears on both Spending and Settings. (owner approved 2026-12-24)

### 235a: Apple Pay has one home

- The sheet at `/dashboard/spending?setup=apple-pay` is the only place to create, see and revoke capture keys. The Apple Pay key card leaves Settings > Advanced, which keeps API callers only.
- The menu item is always there, also when a key exists, because it is also how a lost phone's key is revoked. Its label becomes `Apple Pay setup`. Existing keys and Revoke show at the top of the sheet, under the intro sentence and above the steps.
- Links that pointed to Settings point to the sheet: `capture-shortcut-help.tsx` (on the capture confirm page) and the "capture was reset" banner in `capture-inbox.tsx`. The `Capture key` link in `apple-pay-setup.tsx` goes. Inside the sheet the key step says to use the key card above.
- No change to keys, `/api/capture` or the inbox logic.
- Accepted limit: Back to another route, reload and tab close can still lose a key that was not copied.
- Also touched: `src/lib/constants/routes.ts` (setup param and href) and `src/features/capture-keys/hooks/use-capture-keys.ts` (creating a key fails when offline).

### Replaces

- "Settings > Advanced keeps the key card, because that is where a key is revoked."
- The menu item name `Set up Apple Pay`, in the menu bullet and in Acceptance.
- "whether the key step points to Settings (confirm page)": on the confirm page it points to the sheet.
- "Settings does not use it" (the key-showing callback): Settings no longer renders `CaptureKeysManager`.
- "The captured-expenses banner and the saved-taps note do not change": the "capture was reset" banner changes its link and wording to the sheet.
- In Out of scope, "capture keys, the capture inbox" only as far as the placement and links above.
- In spec 233, "Create, rotate and revoke in Settings, Advanced" and "Settings shows last used": superseded by this spec, noted in spec 233 as part of 235a.

### Files added to 235a

`src/app/dashboard/settings/_sections/advanced-section.tsx`, `src/features/expenses/components/capture-inbox.tsx`, `test/features/expenses/capture-inbox-ui.test.tsx`, `specs/feature/233-background-apple-pay-capture.md` (the superseded note only). No settings test names capture (`test/pages/settings-page.test.tsx` mocks the Advanced section), and the Advanced section description already reads "API callers for the investment API.".

### Acceptance added

- [ ] Settings has no Apple Pay card
- [ ] The confirm page link and the reset banner link both open the sheet
- [ ] An existing key can be revoked from the sheet
- [ ] The one-time key guard still holds

Owner approved on 2026-12-24 ("Add the fix"): the inline row in `src/features/expenses/components/editable-expense-row.tsx` must not blur-save while its Kind dropdown is open; tested in `test/features/expenses/expense-editing.test.tsx`.

## Files

| Slice | Owns                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 235a  | `src/app/dashboard/spending/**`, `src/app/dashboard/expenses/expenses-skeleton.tsx`, `src/features/expenses/components/{apple-pay-setup,capture-shortcut-help,capture-confirm}.tsx`, both expenses barrels, `src/features/capture-keys/components/capture-keys-manager.tsx`, `test/features/capture-keys/capture-keys-manager.test.tsx`, `test/pages/spending-*`, `test/pages/financial-query-states.test.tsx`, `test/components/expenses-skeleton.test.tsx`, `test/features/expenses/capture-shortcut-help.test.tsx` |
| 235b  | `src/features/expenses/components/{expense-table,expense-table-toolbar,sortable-header}.tsx`, `src/features/expenses/lib/expense-table.ts`, `src/components/widgets/{sortable-header.tsx,index.ts}`, `test/features/expenses/{expense-table*,expense-workflows,expense-draft-preservation}`, new widget test                                                                                                                                                                                                          |
| 235c  | `src/features/merchant-rules/**`, `test/features/merchant-rules/**`                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

235c needs 235b's `SortableHeader`. 235a is independent.

## Out of scope

- Import by exception, capture keys, the capture inbox and `/api/capture` (plan `fynfo-capture-write-key`).
- Columns and inline editing of the transactions table. Saved filters. Server-side search.
- Any change to what counts as spending.

## Acceptance

- [ ] `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test:ci`, `pnpm build` green
- [ ] Overview is 2:1 at 1280px, stacked at 375px, full-width chart when nobody owes
- [ ] Set up Apple Pay is in the Add expense menu; the sheet creates a key and shows the steps; the Rules tab has neither; `?view=rules` still opens Rules
- [ ] Tests: the sheet cannot be dismissed while a new key is showing, and closes after Done
- [ ] Tests: a row changed to Transfer stays when its save fails
- [ ] Tests: word order, amount and person search; month filter; default hides transfers and repayments and keeps refunds; toast and hidden-match message; `Clear filters`; page resets on every filter change
- [ ] Tests: rule filter, sort and paging; info popover by keyboard; edit, delete, conflict and unsaved-draft paths as before; the `dialog` layout is unchanged
- [ ] With amounts hidden: search is disabled, empty and not applied to the rows, and no hidden-match count shows
- [ ] Manual at 375px and 1280px, light and dark: no sideways page scroll; add buttons flush right on desktop

## Risk & reversibility

- **Blast radius**: display only. The likeliest harm is a mis-marked purchase dropping out of sight; the toast, the message and the Show filter cover it.
- **Reversibility**: a plain git revert per slice; no data or schema change.
- **Backout plan**: revert the slice's commits. Revert 235c before 235b.

## Open questions

- [x] Q1: One shared split of two thirds to one third, instead of three quarters to one quarter? — Owner: Clarence — A: Recommended yes. (owner approved 2026-12-24)
- [x] Q2: Hide transfers and repayments by default, reachable from Filters, instead of removing them? — Owner: Clarence — A: Recommended yes. (owner approved 2026-12-24)

---
id: '212'
slug: expense-table-actions-column
area: feature
status: shipped # draft | approved | shipped | superseded
author: Claude Code
created: 2026-12-02
approved: 2026-12-02 # owner (Clarence) requested this conversationally: "fix it please ... maybe the split and who should be under actions so that the columns are not so colluded"
shipped: 2026-12-02
impl_pr: none
supersedes:
constitution_satisfies:
  - '§2.5'
constitution_overrides: []
---

# Spec 212: Expense table actions column

## Problem

On the desktop expenses table the 145px Actions column clips the Delete button because the text "Reuse" button takes the width. Nine columns (Date, Type, Kind, Item, Info, Amount, Split, Who?, Actions) in a fixed layout leave every column cramped.

## Constitution check

- Satisfies: `§2.5` (the row stays a client component only because of its existing inline editing; no new client boundary).
- Overrides: none. No server actions, crypto, types or dependencies are touched.

## Solution shape

- `src/features/expenses/components/expense-table.tsx`: drop the Who? and Actions headers and columns; the Split header becomes "Split & actions" and keeps sorting by `splitType`. Column widths rebalanced (Actions 230px), `min-w` lowered to 1100px, empty-state `colSpan` is 7.
- `src/features/expenses/components/editable-expense-row.tsx`: one cell holds the Split select (86px), a compact Who? button (people icon plus count, full names in title and aria-label, masked when amounts are hidden) that still opens `SplitDialog`, then Reuse (icon) and Delete (icon) buttons. Open-state refs and handlers are unchanged. On mobile the cell spans the card width and the Who? button shows the names.
- Tests: existing row tests keep passing; a new test asserts Reuse and Delete have accessible names inside the actions cell.

## Out of scope

Server actions, import/parser code, types, crypto, amount masking behaviour, new dependencies.

## Acceptance

- [ ] `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test:ci`, `pnpm build` green
- [ ] Manual: at 1280px and 1440px the split control, Reuse and Delete are fully visible on every row; 375px card still shows split, Reuse and Delete

## Risk & reversibility

- **Blast radius**: expense table layout only.
- **Reversibility**: single git revert.
- **Backout plan**: revert the implementation commit.

## Open questions

None.

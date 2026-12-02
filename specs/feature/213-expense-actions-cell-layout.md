---
id: '213'
slug: expense-actions-cell-layout
area: feature
status: shipped # draft | approved | shipped | superseded
author: Claude Code
created: 2026-12-03
approved: 2026-12-03 # owner (Clarence) requested conversationally: "the whole section for split & action is not properly formatted. what is that gap on the right side? can you use impeccable to improve it?"
shipped: 2026-12-03
impl_pr: none
supersedes:
constitution_satisfies:
  - '§2.5'
constitution_overrides: []
---

# Spec 213: Expense actions cell layout

## Problem

After spec 212 the "Split & actions" cell is left-aligned in a 230px column while its header is centred, leaving about 70px of dead space on the right. The Split select is 36px tall and the icon buttons 32px, so the controls do not line up, and Who? and Reuse shift the cluster differently from row to row.

## Constitution check

- Satisfies: `§2.5` (no new client boundary; layout and class changes only).
- Overrides: none. No server actions, crypto, types or dependencies are touched.

## Solution shape

- `editable-expense-row.tsx`: the desktop cell is three fixed slots, centred with an 8px gap: Split select (86px), a 36px middle slot, and Delete or Cancel. Who? and Reuse (mutually exclusive) share the middle slot; an `aria-hidden` spacer fills it when neither applies, so controls align down the table. All controls are h-9 / size-9. The Cancel "Saving" state becomes a spinner inside its slot; its aria-label and title are unchanged. Mobile card layout is unchanged (slot wrapper uses `display: contents`, spacer hidden).
- `expense-table.tsx`: actions column 230px -> 190px (86 + 36 + 36 + 16 gap + 16 padding); table `min-w` 1100px -> 1060px; the freed width goes to the flex Info column.
- Tests: assert the middle slot holds Reuse on a saved Self row, Who? on a Shared row and a spacer on a new row.

## Out of scope

Other columns, server actions, types, crypto, dependencies.

## Acceptance

- [ ] `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test:ci`, `pnpm build` green
- [ ] Manual (owner): /expenses desktop cell is centred with no right-hand gap; 375px card unchanged

## Risk & reversibility

- **Blast radius**: expense table layout only.
- **Reversibility**: single git revert.
- **Backout plan**: revert the implementation commit.

## Open questions

None.

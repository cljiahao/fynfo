---
id: 248
slug: small-known-issues
area: fix
kind: owner-authorized remediation
status: shipped
author: Claude (Sonnet 5.6)
created: 2026-12-27
shipped: 2026-12-27
impl_pr: 'direct to main, 313bbc1d'
---

# Small known issues

Owner-authorized remediation under constitution section 7.4 and AGENTS.md section
1.5. This is an audit record, not an approved design spec.

## Owner request (2026-12-27)

After the four issues below were listed to him, Clarence wrote: "fix the small
known issues too".

## Items

1. Monthly Expenses "Avg" label is unreadable over a tall last bar. Handled in
   spec 246; nothing changes here.
2. Salary history on phones: at 375px Total and the edit and delete buttons need
   a sideways swipe (`src/features/salary/components/salary-table.tsx`, five
   columns). Change: below `sm` show Month, Total and actions only; a line's
   name moves under its type.
3. By stock shows "Calculation unavailable" for US rows while the USD/SGD rate
   is still loading (`yield-on-cost-table.tsx`, which is not told about the
   loading state that `distributions-section.tsx` has). Change: pass it down and
   show a placeholder.
4. The 12-month window in `yield-on-cost-table.tsx` and `ttmDistributionsSGD`
   (`dividend-metrics.ts`) uses `setFullYear`, which turns 29 February into
   1 March, so they can disagree with the "Last 12 months" card. Dates may also
   carry a time part, which drops a payment dated today from a text comparison.
   Change: one shared window helper on the calendar day, used by the card, the
   table and the stock breakdown.

## Acceptance

- Each of items 2 to 4 has a regression test that fails before its fix.
- At 375px and 360px the salary history shows Total and both buttons without
  sideways scrolling; wider screens look as before.
- By stock never says "Calculation unavailable" while the rate is loading, and
  still says it when the rate fails.
- On 29 February the table and the card count the same payments.
- `pnpm format:check`, `lint`, `typecheck`, `test:ci` and `build` pass.

## Rollback

Revert the commits. No data, schema or dependency changes.

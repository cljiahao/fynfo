---
id: audit-249
slug: ui-check
area: audit
status: approved # owner-authorized audit record (CONSTITUTION §7.4); findings not owner-reviewed
author: Claude
created: 2026-12-28
approved:
shipped:
impl_pr:
constitution_satisfies: ['§2.6', '§4.2', '§7.4']
constitution_overrides: []
---

# Phone UI check of the bell, navbar, bottom bar and spending row, 2026-12-28

## Request and scope

Clarence, on 2026-12-28, about the UI/UX that went live on 2026-12-27: "i'll check the uiux.
actualyl can you check for me?" That authorizes an audit and remediation under CONSTITUTION §7.4
and AGENTS §1.5: clear small defects with their tests. A redesign, a new feature or a matter of
taste is listed under Suggestions. No migration, dependency, API, crypto or governance change.
Approval of the individual findings is not claimed.

## Method

A production build of the app against a new local Supabase stack with synthetic data, driven in a
headless Chrome with iPhone emulation (390x844 and 375x667, DPR 3, touch, iOS user agent,
emulated safe-area insets), plus 768px and 1440px, light and dark.

## Findings to fix

| #   | Finding                                                                                                    | Affected paths                                   | Change                                              |
| --- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------ | --------------------------------------------------- |
| 1   | In the split dialog on a phone, a long name breaks every few letters into a six-line column.               | `features/expenses/components/split-dialog.tsx`  | Narrower cell padding and columns on phones.        |
| 2   | In the same dialog, "Split evenly" runs into the note beside it.                                           | same                                             | A gap.                                              |
| 3   | On desktop an amount in the millions loses its last digit (`1234567.8`); captured items have less room.    | `features/expenses/components/expense-table.tsx` | Wider Amount and Item columns; Info takes the rest. |
| 4   | Opening the bell with the keyboard lands on the first tap's Add, so a second Enter saves a held duplicate. | `features/expenses/components/notification-*`    | Focus the panel heading on open.                    |
| 5   | A negative or zero amount is refused with "Date and amount are required", though both are filled in.       | quick add and row in `features/expenses`         | The message says the amount must be above 0.        |

Acceptance: a regression test for each behaviour that a test can see (4, 5), the layout ones
(1 to 3) rechecked in the browser, and the five gates pass. Rollback: revert the fix commit; no
stored data changes shape.

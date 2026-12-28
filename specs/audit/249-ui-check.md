---
id: audit-249
slug: ui-check
area: audit
status: shipped # owner-authorized audit record (CONSTITUTION §7.4); findings not owner-reviewed
author: Claude
created: 2026-12-28
approved:
shipped: 2026-12-28
impl_pr: 'direct to main, 3ff46141'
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

## Results

Findings 1 to 5 are fixed and rechecked in the browser. Tests cover 4 and 5; 1 to 3 are layout, which
jsdom cannot measure.

| Check                                | Result                                                                                          |
| ------------------------------------ | ----------------------------------------------------------------------------------------------- |
| Sign in, unlock, Home                | Pass, light and dark.                                                                           |
| Bottom bar tabs and last content     | Pass: active state, footer clear of the bar, five tabs for a household member fit at 375px.     |
| Typing                               | Pass: the bar hides and a low button gets the tap. The keyboard was a shrunken viewport.        |
| Bell                                 | Pass: empty, saved, duplicate, foreign, 24 taps scrolled, Add, confirmed Discard, badge, reload |
| Bell to the exact row                | Pass: from another page and with a filter on; search results too.                               |
| Spending rows, 390, 768 and 1440px   | Pass after fix 3. At 768px the table scrolls sideways.                                          |
| Search, hidden amounts, account menu | Pass.                                                                                           |
| Dialogs and toasts against the bar   | Pass.                                                                                           |
| Capture-reset warning                | Pass after altering the stored public key in the test database. See below.                      |
| Keyboard, console, 375px overflow    | Pass after fix 4: no console errors and no page overflow.                                       |

Not verified: a real iPhone (safe area, keyboard, the returning bar) and a landscape notch.

## Outside this audit

A vault reset (only `DELETE /api/vault`; no screen offers it) shows no capture warning: the database
trigger removes the keys and any waiting tap, so there is nothing left to fail the key check. The
records sealed with the old PIN stay, and Home then reports "Couldn’t load expenses". Both are in the
API and database, which this audit does not change.

## Suggestions, not built

- A phone row is about 580px of unlabelled boxes, one expense to a screen. A compact read row that
  opens into the editor would read far better.
- The captured icon indents Item out of line with the other fields on a phone.
- The bell panel's title scrolls away, and it has no close button.
- The bell's "tap" is jargon to a first-time reader, and its buttons are 32px high.
- Search lists empty sources ("0 records loaded") above the matches and shows ISO dates.
- The active marker on the bottom bar's top edge can read as an underline of the page text.
- Closing the capture-reset warning drops keyboard focus, and it does not say waiting taps were lost.

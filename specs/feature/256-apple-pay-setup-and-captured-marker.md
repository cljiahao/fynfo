---
id: '256'
slug: apple-pay-setup-and-captured-marker
area: feature
status: shipped
author: Claude Code
created: 2027-01-02
approved: 2027-01-02
shipped: 2027-01-02
impl_pr: https://github.com/cljiahao/fynfo/commit/faca725c5d628403d967961a42939bbfe0df88a0
supersedes: # none; reverses the Add menu placement of Apple Pay setup in spec 235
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
constitution_overrides: []
---

# Spec 256: Apple Pay setup placement, iOS 27 steps and the captured marker

## Problem

Owner review, 2027-01-02. Three things are wrong:

- "Apple Pay setup" sits in the Add expense menu. It is a one-time setup, not a way to add an expense.
- The setup steps were written before iOS 27, which moves automations into shortcuts.
- A phone icon marks captured expenses. It is unclear, and it pushes that row's Item box out of line with the other rows.

## Constitution check

- Satisfies: `§1.1`; `§2.1` (no encryption change, and the new filter runs on rows already decrypted in the browser); `§2.2` (no new mutation); `§2.4`; `§2.6`; `§2.7`; `§3.2` (no new dependency); `§3.4`; `§4.1`.
- Overrides: none. No new `'use client'` file is added, so no `§2.5` note is needed. No `HARD` rule is touched.

## Findings (at `origin/main`, `3ce32466`)

### A. Setup placement

- "Apple Pay setup" is the third item of the Add expense menu, after Manual and Import statement (`src/app/dashboard/spending/spending-view.tsx`). It pushes `?setup=apple-pay` and keeps `add` and `view`.
- The same file gives `PageViews` an `action` only on Overview ("Review month"). Below `sm` that button is icon only, with an overlay that widens its touch area to 44px.
- `src/app/dashboard/spending/apple-pay-sheet.tsx` returns focus on close to `ADD_EXPENSE_BUTTON_ID` (`spending-views.ts`).
- The sheet is also opened by links from `capture-shortcut-help.tsx` (shown on the confirm page) and from the key reset banner in `capture-inbox.tsx`.
- History: spec 228 Q4 put setup under Spending > Rules. Spec 235 moved it to the Add menu because it was hidden at the bottom of Rules.

### B. Setup steps

- `src/features/expenses/components/capture-shortcut-help.tsx` describes the background method (`POST /api/capture`) in 8 steps, then the old link method as a fallback. Step 2 uses the pre-iOS 27 path. Use Model (step 3) comes before "If Merchant has any value" (step 4), so a transit tap can still run the model.
- `docs/guides/apple-pay-shortcut.md` describes **only the old link method**. It has no `/api/capture`, capture key or request body.
- The two disagree on the install link. The app says to paste the capture key into the Authorization header. The guide says to change the address in a Text action.
- `CAPTURE_SHORTCUT_INSTALL_URL` is empty (`src/features/expenses/constants.ts`), so no install link is shown today.
- The request body (`captureBodySchema`, `src/lib/capture-ingest.ts`) takes `amt`, `merchant` and optional `cat`, and also accepts optional `cur` and `at`. The response is `{ "result": "ok" }` on success (`src/app/api/capture/route.ts`).

### C. Captured marker

- `editable-expense-row.tsx` draws a `Smartphone` icon before the Item input when `data.capture` is set. Audit 246 added it because the earlier "Captured" chip made rows taller.
- `capture` is set by the two Apple Pay paths only: background taps filed from the inbox (`capture-inbox-actions.ts`) and the link method (`capture-actions.ts`).
- **There is no PayNow or PayLah capture.** Spec 221 slice 4 was gated on an owner check and is not in the code. PayNow and PayLah reach Fynfo by statement import or by hand.
- Imported rows do not carry `capture`. When a statement row matches a captured expense, the import skips the statement row and the captured expense keeps its marker. If the owner undoes the skip, the extra imported row has no marker.
- Editing keeps the marker (`upsertExpense`). Copying a row does not (`lib/reuse-draft.ts`). Restore keeps it (`features/profile/lib/restore-payload.ts`).
- While amounts are hidden, only search is disabled and ignored, because it matches amounts. Category, Month, Split and Show stay usable (`expense-table.tsx`, `expense-table-toolbar.tsx`).
- New rows use `bg-accent/30`. A row jumped to uses `bg-accent` and a 2px inset `outline-ring`.

## Solution shape

### A. Apple Pay setup is a Transactions tab button

- Remove the menu item. The Add expense menu keeps Manual and Import statement.
- When the Transactions view is open, `PageViews` `action` is an outline button "Apple Pay setup" with the `Smartphone` icon. Overview keeps "Review month". Rules has `null`.
- It pushes the same URL as the menu item does now, so browser Back closes the sheet.
- Phone (below `sm`): copy the Review month treatment. Icon only, `36px` wide, the label kept as `sr-only` text, and the overlay that widens the touch area to 44px.
- New constant `APPLE_PAY_SETUP_BUTTON_ID` in `spending-views.ts`, set on the button.
- Focus on close: the Apple Pay setup button if it is on the page, otherwise the Add expense button. The fallback covers a direct link that opened the sheet on Overview or Rules. It does not switch tabs. Update the comment above `restoreFocus`, which mentions the menu item.
- Unchanged: the sheet, `?setup=apple-pay`, capture keys, the held-key guard, revoke, and the links from the confirm page and the key reset banner.
- This reverses the Apple Pay part of spec 235. A top-of-tab button fixes what 235 complained about (hidden at the bottom of Rules). It sits on Transactions rather than Rules (owner decision 2027-01-02, after seeing it live): setup is about how expenses get in, and captured expenses and the Source filter are on Transactions. A separate tab was rejected because setup is rarely opened again.

### B. Setup steps for iOS 27

**Sources.** Confirmed from Apple pages (as of 2027-01-02):

- [Automations](https://support.apple.com/guide/shortcuts/apdfbdbd7123/ios): open or create a shortcut, tap Edit, then Automation, and choose a trigger. The trigger is listed as "Transaction". To run without asking: Edit, Info button, Privacy, turn on "Allow Running When Locked". Some actions may also need to be set to run automatically.
- [Use Model](https://support.apple.com/guide/shortcuts/tpg3vrvwmclv): options are On-Device, Cloud, Cloud Pro and Extension Model. It needs an iPhone 15 Pro, 15 Pro Max, or iPhone 16 or later, with Apple Intelligence on.
- [Get Contents of URL](https://support.apple.com/guide/shortcuts/apd58d46713f/ios): Show More, Method POST, Request Body JSON.
- [iOS 27](https://support.apple.com/en-us/149045): automations are built into shortcuts, including shared ones.

**Third-party only**, not confirmed by Apple: the trigger shows as "Wallet" on iOS 26; the "Run Immediately" wording; the iOS 27 label "When Any Card is tapped"; Mobile Data turned off for Wallet (Settings, Apps, Wallet) makes the automation fail.

**New step order**, used by the in-app help and the guide:

1. Create a capture key.
2. Create a shortcut, tap Edit, then Automation, choose Transaction and the cards.
3. Let it run without asking: Edit, Info, Privacy, "Allow Running When Locked". Set any action that still asks to run automatically.
4. Add "If Merchant has any value". Everything below goes inside it.
5. Optional: Use Model, with the existing prompt. State the device requirement here and say On-Device.
6. Get Contents of URL: Show More, POST, header `Authorization`.
7. Request Body JSON: `amt`, `merchant`, optional `cat`.
8. Get Dictionary Value `result`.
9. If it is not `ok`, show the notification.

- Seen in the owner's iOS 27 shortcut (screenshots 2027-01-02): a Text action holding Dictionary Value sits between steps 8 and 9, which makes the text comparison available; the result check and notification sit inside the Merchant If, before its End If, or a skipped tap can raise a false alert; the trigger's arrow holds the Automation (on) and Notify (off) switches.
- Add one short note for iOS 26 and earlier: Shortcuts app, Automation tab, New Automation, Transaction (may show as "Wallet"), Run Immediately.
- Add a line saying that anyone whose automation already works does not need to redo it.
- Add a troubleshooting line: if taps fail on mobile data, check Settings, Apps, Wallet, Mobile Data. Word it as a thing to try.
- The request contract does not change. `CAPTURE_SHORTCUT_PROMPT` does not change.
- The old link method stays as the fallback. Only its automation setup wording changes.

**Guide changes** (`docs/guides/apple-pay-shortcut.md`), by section:

| Section                             | Change                                                                                                                                                                                            |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Intro                               | Lead with the background method: no Safari, the tap is filed at the next unlock.                                                                                                                  |
| What it does and what stays private | Rewrite for the background method: the tap goes to `/api/capture` over HTTPS and is sealed to your capture public key before it is stored. The `#` and local storage points move to the fallback. |
| Before you start                    | Add the capture key and the Use Model device requirement.                                                                                                                                         |
| Create the iCloud link              | Points at the new steps. Never share a shortcut that holds your key.                                                                                                                              |
| Using the link                      | Paste the capture key into the Authorization header and check the address. Replaces the Text action wording.                                                                                      |
| Set it up                           | The new step order above, the iOS 26 note and the "already working" line.                                                                                                                         |
| What happens after a tap            | Background behaviour. The Safari flow moves to the fallback.                                                                                                                                      |
| What the page accepts               | Moves into the fallback section, text unchanged.                                                                                                                                                  |
| How it works with statement import  | Unchanged.                                                                                                                                                                                        |
| Limitations, Troubleshooting        | Add: an offline background tap is not retried; the failure notification; Mobile Data. The link method rows move to the fallback.                                                                  |
| New: Old link method (fallback)     | Holds the current "Build the link" and "Open the link" steps and their tables. Says not to run both automations.                                                                                  |

### C. A coloured line marks captured rows

- Remove the `Smartphone` icon and its wrapper spacing, so every Item input lines up.
- Draw a 3px inset shadow on the left edge in `--brand`. An inset shadow takes no layout space, so there is no added height and no shift.
  - From `md`: on the first cell (the Date cell), which is the row's left edge.
  - Below `md`: on the row itself, which is the card. It follows the card's rounded corner.
- Token: `--brand` (`src/app/globals.css`). It is the app's blue accent, so it does not read as error (`--destructive`), warning, gain or loss. It changes with the theme. No token is added.
- Computed contrast, to be checked on screen:

| Behind the line                             | Light | Dark  |
| ------------------------------------------- | ----- | ----- |
| Page background                             | 4.5:1 | 7.2:1 |
| New or jumped-to tint                       | 4.4:1 | 5.8:1 |
| Row at `opacity-80` (transfers, repayments) | 3.3:1 | 5.0:1 |

- With the new-row tint: a new row never has `capture`, so they do not meet.
- With the jump-to state: the tint sits behind the line. The outline is `--ring`, which equals `--brand`, so for a few seconds the line merges into the outline. It returns when the highlight ends.
- Screen readers: "Captured from Apple Pay" as `sr-only` text in the row's first cell.
- Saying what the line means (owner decision 2027-01-02, after seeing it live, asking for an "(i) or hover"). A hover does nothing on a phone, so there are both: a muted text line between the toolbar and the table, a 3px `--brand` bar (`aria-hidden`) followed by "Captured from Apple Pay", shown only while a row on the current page is captured; and a native `title` with the same words on a captured row's first cell. While amounts are hidden both stay, like the line. The filter option labels are unchanged.

### C. Source filter

- `lib/expense-table.ts`: `sourceFilter?: 'all' | 'captured' | 'other'` on `ExpenseFilters`, `'all'` in `UNFILTERED`. `filterExpenses` keeps rows by whether `capture` is set. `filtersHiding` then covers it, so a jump to a hidden expense resets it.
- `expense-table-toolbar.tsx`: a "Source" select in the Filters popover with All, Captured and Not captured. Default All. The Captured option has a small `--brand` bar (`aria-hidden`) like the row line, which explains the colour.
- It counts in the Filters badge and resets with Clear filters.
- While amounts are hidden it stays usable and applied, like Category and Split, because it reveals no amount. The line also stays visible, as the icon does today.
- "Captured" means Apple Pay only. Imported and hand-entered rows are "Not captured".

### Slices

No two slices share a file. Each can ship alone.

| Slice       | Files                                                                                                                                                                                                                                                                                                                 |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 Placement | `src/app/dashboard/spending/{spending-view.tsx,spending-views.ts,apple-pay-sheet.tsx}`; `test/pages/{spending-view,spending-page,spending-apple-pay}.test.tsx`                                                                                                                                                        |
| 2 Steps     | `src/features/expenses/components/capture-shortcut-help.tsx`; `docs/guides/apple-pay-shortcut.md`; `test/features/expenses/capture-shortcut-help.test.tsx`                                                                                                                                                            |
| 3 Marker    | `src/features/expenses/components/{editable-expense-row,expense-table-toolbar}.tsx`; `src/features/expenses/lib/expense-table.ts`; `test/features/expenses/{expense-editing.test.tsx,expense-table.test.ts,expense-table-filters.test.tsx,expense-jump.test.tsx}`. `expense-table.tsx` only if the new type needs it. |

The owner checks in Open questions were answered 2027-01-02, so no slice is waiting on them.

## Out of scope

- The capture API, capture keys, encryption, the capture inbox and the install link.
- Other tables, and the "captured" wording on the statement import screen.
- PayNow or PayLah capture.
- New colour tokens, dependencies or migrations.

## Acceptance

Slice 1:

- [ ] `spending-page.test.tsx`: "offers only the two add modes in the Add expense menu".
- [ ] `spending-view.test.tsx`: "puts Apple Pay setup on the tab row, on Transactions only"; "opens Apple Pay setup from the Transactions button without dropping the panel". The existing tests that use the menu item are updated.
- [ ] `spending-page.test.tsx`: "returns focus to the Transactions setup button when the sheet closes".
- [ ] `spending-apple-pay.test.tsx`: "returns focus to the Apple Pay setup button on close"; "returns focus to Add expense when the button is not on the page".

Slice 2:

- [ ] `capture-shortcut-help.test.tsx`: "lists the steps in the order Shortcuts runs them" expects If Merchant, Use Model, Get Contents of URL, Get Dictionary Value; "states the Use Model device requirement"; "keeps a note for iOS 26 and earlier"; "says a working automation needs no change". The step count (8 today) is updated.
- [ ] The guide matches the in-app step order and contains no unconfirmed claim as fact.

Slice 3:

- [ ] `expense-editing.test.tsx`: "marks only captured rows with a line and hidden text, and keeps the marker on save" (replaces the icon test), covering the `title`.
- [ ] `expense-table-filters.test.tsx`: "explains the captured line only while a captured row is on the page"; "shows no captured legend when nothing was captured".
- [ ] `expense-table.test.ts`: "filters by source"; "filtersHiding clears the source filter".
- [ ] `expense-table-filters.test.tsx`: "counts and clears the source filter"; "applies the source filter while amounts are hidden".
- [ ] `expense-jump.test.tsx`: "clears the source filter to show the target".

All:

- [ ] `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test:ci`, `pnpm build` green.
- [ ] Spec hash matches at impl time.

Manual:

- [ ] At 375px the Transactions tab row fits three tabs and the icon button, and the button can be tapped just outside its border.
- [ ] Open and close the sheet from the button, and from a direct link on Overview. Focus lands as described.
- [ ] Light and dark, desktop and 375px: the line shows on captured rows, including a transfer and a jumped-to row. Row heights and Item boxes match uncaptured rows.
- [ ] Desktop Safari or iPhone Safari shows the line, since shadows on table parts differ between browsers.
- [ ] The owner checks below, on a real iPhone.

## Risk & reversibility

- **Blast radius:** the Spending page, the setup help and the guide. No data, schema or API change. Wrong steps could make an owner build a shortcut that captures nothing; statement import still catches those expenses. A thin line is easier to miss than an icon; the filter gives a second way to find captured rows.
- **Reversibility:** each slice is a plain git revert.
- **Backout plan:** revert the slice's commit and redeploy. Shortcuts already set up keep working either way.

## Open questions

Owner checks on a real iPhone, answered before the setup wording is fixed. They were answered 2027-01-02, before the setup wording was fixed. Two things remain unconfirmed on a real phone: that Info > Privacy > "Allow Running When Locked" exists on the owner's phone, and a real tap from the lock screen.

- [x] Q: On iOS 27, what does the automation trigger screen show (trigger name, card choice, the run-without-asking control)? — Owner: Clarence — A: answered by owner screenshots 2027-01-02. The trigger block reads "When Any Card is tapped"; "Any Card" picks cards; the arrow beside it opens Categories, Merchants, an Automation switch and a Notify switch. The Info button's Privacy screen is not in the screenshots.
- [x] Q: Does Use Model run while the phone is locked? If not, should the steps drop it or warn? — Owner: Clarence — A: not tested; the step stays optional and says it has not been tested with the phone locked.
- [x] Q: What does Get Contents of URL call the headers section? — Owner: Clarence — A: "Headers", with "Add new header" (owner screenshots 2027-01-02).

Decisions to confirm at approval:

- [x] Q: The guide only covers the old link method. Is rewriting it to lead with the background method, as in the table above, in scope? Proposed: yes, because the new steps have nowhere else to go. — Owner: Clarence — A: yes, owner approved 2027-01-02.
- [x] Q: Does the setup button belong on the Rules tab or the Transactions tab? — Owner: Clarence — A: Transactions, decided 2027-01-02 after seeing it live. Setup is about how expenses get in, and captured expenses and the Source filter are on Transactions.
- [x] Q: How does someone learn what the blue line means? — Owner: Clarence — A: asked for an "(i) or hover", 2027-01-02. Answered with a legend above the table, which works on a phone, and a hover title on the row.

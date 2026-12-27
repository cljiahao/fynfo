---
id: 242
slug: ui-follow-ups
area: fix
status: shipped
author: Claude (Sonnet 5.6)
created: 2026-12-26
approved: 2026-12-26
shipped: 2026-12-27
impl_pr: 'direct to main, 4ac41e3'
supersedes:
constitution_satisfies:
  - '§2.4'
  - '§2.5'
  - '§2.6'
  - '§2.7'
  - '§3.4'
  - '§4.1'
  - '§4.3'
  - '§4.4'
  - '§4.5'
  - '§5.1'
constitution_overrides:
---

# Spec 242: Six screen faults

## What changes on screen

1. Reloading Spending, Wealth, Income or Settings no longer flickers. The
   "Household" menu link appears a moment after the page does.
2. New Trade: a fee you typed stays. Clear the fee box to get the calculated
   fee back.
3. New Trade: pressing Add Trade with no ticker shows "Enter a ticker" next to
   the ticker.
4. Monthly Expenses chart: the "Avg" label sits above its dashed line, clear of
   the month names.
5. Cancelling a new rule you have not typed anything into closes it without
   asking.
6. Rule editor: the info button shares a line with the heading "New rule" or
   "Edit rule".

The UI improvements to be sent later are not part of this.

## Problem

An earlier browser check on local seed data found six faults: a React hydration
error (#418) on reload of four pages, a typed trade fee being overwritten, no
visible message for an empty new ticker, overlapping chart labels near zero, a
discard question for an untouched rule, and an info button alone in its own row.

## Constitution check

- Satisfies: `§2.4` (no page gains a data fetch), `§2.5` (no new client
  boundary; `HydrationReady` is already one), `§2.6` and `§2.7` (existing barrel
  and named exports), `§3.4` (file names), `§4.1`, `§4.3`, `§4.4` (gates, no
  suppressions), `§4.5` (Home timing check below), `§5.1` (the key and PIN
  handling are untouched).
- Overrides: none. No `HARD` rule changes.
- No new dependency, no migration, no protected file.

## Solution shape

Each fault lists the cause (from reading the code) and the fix. Slices A to D
share no file and can be built in any order.

### Fault 1: hydration error #418 (slice A)

Cause. The mechanism is confirmed by reading; that it produces the observed
error is timing-dependent and not yet reproduced by the implementer.

- One query cache serves the whole app (`src/components/layout/providers.tsx`).
- Off Home the summary publisher starts at once
  (`src/features/investment-api/components/timeline-summary-publisher.tsx:164-167`)
  and reads snapshots, settings, expenses, trades, household plan, profile,
  salary and dividends
  (`src/features/investment-api/hooks/use-publish-on-unlock.ts:74-89`).
- The navbar reads the household at once
  (`src/components/layout/dashboard-navbar.tsx:45`).
- The server renders these pages in their loading state. If the layout's reads
  fill the cache before the page's Suspense boundary hydrates, the browser's
  first render has data where the server sent a skeleton
  (`spending-view.tsx:48-50`, `wealth-view.tsx:61-81`,
  `income-view.tsx:28-32`, `settings/_sections/profile-section.tsx:41-45`).
- Only Home sends the "page hydrated" signal today
  (`src/features/overview/components/overview-prefetch.tsx:47`).

First step: reproduce on the base commit with a production build. If it does not
reproduce, stop and report before changing anything.

Fix.

- Add `<HydrationReady />` to every rendered dashboard page, inside the same
  Suspense boundary as the view. Redirect-only pages get nothing.
- The publisher waits for `usePageHydrated()` on every route. On Home it keeps
  its wait for first paint. The 10 s fallback and the latch stay, now on every
  route. The `fynfo:publisher-release` mark stays Home-only.
- `useHousehold` takes an optional `enabled`; the navbar passes
  `usePageHydrated()`. Other callers are unchanged.

Files:

- `src/app/dashboard/spending/page.tsx`
- `src/app/dashboard/wealth/page.tsx`
- `src/app/dashboard/income/page.tsx`
- `src/app/dashboard/settings/page.tsx`
- `src/app/dashboard/household/page.tsx`
- `src/app/dashboard/household/spending/page.tsx`
- `src/app/dashboard/household/goals/[goalId]/page.tsx`
- `src/app/dashboard/expenses/capture/page.tsx`
- `src/app/dashboard/admin/page.tsx`
- `src/app/dashboard/admin/ocr-dump/page.tsx`
- `src/features/investment-api/components/timeline-summary-publisher.tsx`
- `src/features/household/hooks/use-household.ts`
- `src/components/layout/dashboard-navbar.tsx`
- `test/features/investment-api/timeline-summary-publisher.test.tsx`
- `test/components/layout/dashboard-navbar.test.tsx`
- `test/pages/dashboard-hydration-ready.test.tsx` (new)

Regression tests:

- Off Home, the publisher does not mount before the signal, mounts after it, and
  mounts at the 10 s fallback without it.
- The navbar does not call `getHousehold` before the signal, and shows the link
  after it.
- Every `page.tsx` under `src/app/dashboard` that renders (not a redirect)
  includes the signal, so a new page cannot miss it. `(overview)` gets it
  through `OverviewPrefetch`.

### Fault 2: typed trade fee is replaced (slice B)

Cause, confirmed: `autoFillFees` overwrites the fee whenever a fee can be
calculated and the trade is new
(`src/features/equity/components/trade-form.tsx:120-136`). Choosing or typing a
ticker calls it (`:154-167`), as do broker, action, shares, price, CDP and P/O.
Nothing records that the fee was typed.

Fix: remember that the user typed a fee, and have `autoFillFees` leave it alone.
Clearing the box, or reopening the dialog for a new trade, turns calculation
back on. Editing a saved trade already never auto-fills.

### Fault 3: no message for an empty new ticker (slice B)

Cause, partly confirmed: the ticker has no field rule, so it never gets an
inline message (`trade-form.tsx:405-450`); only Shares, Price and Market do.
By reading, a general toast "Please fill in all required fields" should still
appear (`:195`, or `:248` when Shares or Price is also invalid). Why the
check saw no message at all is not confirmed.

First step: reproduce, and record whether the toast appears. If it does not,
find out why before fixing; if the cause is outside slice B's files, stop and
report.

Fix: a required rule on the ticker (blank or spaces fail), shown as "Enter a
ticker" under the New ticker box, or under the search box if no new ticker was
chosen. It clears once a ticker is entered. It appears together with the Shares
and Price messages. The toast stays.

Files (faults 2 and 3):

- `src/features/equity/components/trade-form.tsx`
- `src/features/equity/components/ticker-combobox.tsx`
- `test/features/equity/trade-form-entry.test.tsx` (new)

Regression tests:

- Type a fee, then choose a ticker, then change shares: the fee is unchanged.
- Clear the fee, then change the price: the calculated fee returns.
- Close and reopen for a new trade: calculation is on.
- Add new ticker, leave it blank, submit: "Enter a ticker" shows and nothing is
  saved. The same with Shares also blank shows both messages.

The amount parsing rules (`numeric-input`) are not touched.

### Fault 4: chart labels overlap near zero (slice C)

Cause, not confirmed: the report did not name the chart. The likely one is
Monthly Expenses. Its "Avg" label is placed below the dashed average line
(`insideTopRight`,
`src/features/expenses/components/expense-chart-content.tsx:167-176`). When the
average is small against the tallest month, the line sits near the bottom and
the label runs into the month names.

First step: reproduce on local seed data at 375 and 1280 px, checking the other
charts with near-zero values too. If the overlap is on a different chart, stop
and amend this spec.

Fix: place the label above the line (`insideBottomRight`).

Files:

- `src/features/expenses/components/expense-chart-content.tsx`
- `test/features/expenses/expense-chart-label.test.tsx` (new)

Regression test: the average line's label is positioned above the line. The
overlap itself is checked in the browser.

### Faults 5 and 6: rule editor (slice D)

Cause of 5, confirmed: the discard check asks whenever a draft exists, edited or
not (`src/features/merchant-rules/components/merchant-rule-manager.tsx:85-87`),
and the dialog does the same (`merchant-rules-dialog.tsx:41`).

Fix: one shared definition of a blank new rule, used both to create it and to
test it. A new rule that still equals the blank one closes without asking, in
the editor and in the dialog. A new rule pre-filled from a statement row still
asks.

Cause of 6, confirmed: on the Rules page, while a draft is open, the info button
has its own right-aligned row (`merchant-rule-manager.tsx:227-231`).

Fix: that row gets the visible heading "New rule" or "Edit rule" on the left
(hidden from screen readers, which already have the form's own label). The row
stays outside the form so the button keeps working when saving is blocked.

Files:

- `src/features/merchant-rules/lib/blank-rule.ts` (new)
- `src/features/merchant-rules/components/merchant-rule-manager.tsx`
- `src/features/merchant-rules/components/merchant-rules-dialog.tsx`
- `test/features/merchant-rules/merchant-rule-manager.test.tsx`
- `test/features/merchant-rules/merchant-rules-dialog.test.tsx`

Regression tests:

- New rule, then Cancel: no question, editor closes.
- New rule, type a name, then Cancel: asks; refusing keeps the draft.
- Closing the dialog on a blank new rule does not ask; on a typed one it does.
- On the page layout with a draft open, the heading and info button render in
  the same row.

## Out of scope

- The UI improvements the owner will send later.
- Specs 239, 240 and 241, capture files, and amount or currency parsing
  (`src/lib/utils/numeric-input.ts`, `src/components/numeric-input.tsx`).
- Prefetching data on more pages.
- Any change to what the publisher publishes or to fee formulas.
- The discard question when editing a saved rule without changing it.

## Acceptance

- [ ] `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test:ci` and
      `pnpm build` green, including the regression tests above.
- [ ] Faults 1, 3 and 4: the reproduction result on the base commit is recorded
      in the implementation report.
- [ ] Reload matrix, production build, local seed data: 5 hard reloads each, no
      #418 in the console.

| Page     | Light 375 | Light 1280 | Dark 375 | Dark 1280 |
| -------- | --------- | ---------- | -------- | --------- |
| Spending | [ ]       | [ ]        | [ ]      | [ ]       |
| Wealth   | [ ]       | [ ]        | [ ]      | [ ]       |
| Income   | [ ]       | [ ]        | [ ]      | [ ]       |
| Settings | [ ]       | [ ]        | [ ]      | [ ]       |

- [ ] Home timing, same machine and data, 5 reloads on the base commit and 5
      after: record the median time of the `fynfo:publisher-release` mark
      (detail `signal`, never `fallback`) and of the last server action
      finishing. Neither median is more than 100 ms later.

      Result, 2026-12-27: within the limit. Production builds of `05d3f09` and of
      this branch ran side by side against the local test stack and were hard
      reloaded in turn at 1280 px, light theme, in headless Chrome: 20 reloads
      each after 2 warm-up loads, `signal` every time. Median mark 465 ms before
      and 485 ms after (+20); median last server action 1572 ms before and
      1623 ms after (+51). Median of the paired differences: -6 ms and +19 ms.
      The PC was shared and single loads varied widely (mark 380-924 ms before,
      409-992 ms after; last action 1348-3919 ms before, 1384-3869 ms after), so
      this rules out a slowdown of seconds, not one of a few tens of ms.

- [ ] After a PIN unlock and after an idle re-lock on Spending, the summary
      still publishes without waiting for the 10 s fallback.
- [ ] Browser: New Trade keeps a typed fee; an empty new ticker shows the
      message.
- [ ] Browser: the Avg label overlaps no month name at 375 and 1280 px, light
      and dark, with a small average; with all months equal it is not clipped.
- [ ] Browser: faults 5 and 6 behave as described at 375 and 1280 px.
- [ ] Spec hash matches at implementation time.

## Risk & reversibility

- **Blast radius**: slice A changes when background reads start on every
  dashboard page. A page without the signal would delay the published summary
  and the Household link: the summary recovers after 10 s, the link only on
  moving to a page that sends the signal (error screens have none). Slice B can
  leave a stale typed fee if the trade changes afterwards; the trade summary
  shows the fee before saving. Slices C and D are visual or prompt-only.
- **Reversibility**: a git revert per slice. No stored data changes.
- **Backout plan**: revert the slice's commit and redeploy.

## Open questions

Each has a recommended answer; approving the spec accepts it.

- [x] Q: Keep a typed fee even after shares, price or broker change? Owner:
      Clarence. A: recommended yes; clearing the box recalculates.
      (accepted with approval, 2026-12-26)
- [x] Q: Is a short delay before the Household menu link acceptable? Owner:
      Clarence. A: recommended yes.
      (accepted with approval, 2026-12-26)
- [x] Q: Info button beside a new "New rule" heading, rather than beside Save?
      Owner: Clarence. A: recommended the heading.
      (accepted with approval, 2026-12-26)
- [x] Q: Also skip the discard question for a saved rule opened and not changed?
      Owner: Clarence. A: recommended not in this spec.
      (accepted with approval, 2026-12-26)

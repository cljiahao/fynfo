---
id: 243
slug: screen-tidy-up
area: feature
status: shipped
author: Claude (builder), from Clarence's review of the live app
created: 2026-12-26
approved: 2026-12-26
shipped: 2026-12-27
impl_pr: 'direct to main, 647aa19'
supersedes: # parts only; 228 (Home freedom line), 225 and 234 (its placeholder), 236a (Investments intro line), 236b (reliefs line above the cards)
constitution_satisfies:
  - '§1.1'
  - '§2.1'
  - '§2.4'
  - '§2.5'
  - '§2.6'
  - '§2.7'
  - '§3.2'
  - '§3.4'
  - '§4.1'
  - '§4.2'
  - '§4.5'
constitution_overrides: []
---

# Spec 243: Less clutter on Home, Spending, Wealth, Income and Settings

## What changes on screen

1. **Home:** the "Financial freedom" line goes. The Freedom tab already has it.
2. **Home:** one new chart, take-home pay against spending for the last 12
   full months, with the amount saved. Nothing else is added.
3. **Home:** "No expenses this month" is grey, not green.
4. **Spending, desktop:** Monthly Expenses and Who Owes You are the same
   height, and the last name in Who Owes You looks like the others.
5. **Spending:** Review month moves up to the tab row, on the right, on the
   Overview tab only.
6. **Wealth, Investments:** four lines of small print become one, "Prices from
   24 Dec, may be delayed", with an info button for the rest.
7. **Income, Tax & CPF:** the "Tax reliefs $2,500 Edit" line goes. The total
   sits on the "Relief breakdown" row in each card, with one pencil in the
   first card.
8. **Settings, Profile:** no "Open Household" card once you have a household.
9. **Settings:** the Help section goes. The footer already has Help.

## Problem

Owner review, 2026-12-26. The rule for judging it: "making it simple sleek
clean and minimalist. we shouldnt have so many different places for the same
thing." Home repeats the Freedom tab and shows no trend of its own. A month
with nothing recorded is coloured as good news. Two Spending cards end at
different heights and Review month floats on its own row. Investments opens
with a paragraph. Reliefs, Household and Help each have a second place.

## Constitution check

- Satisfies: `§1.1`; `§2.1` (the chart is worked out in the browser from the
  salary and expense reads Home already makes; nothing new is read, stored or
  sent); `§2.4` (pages still compose feature components and fetch nothing);
  `§2.6`, `§2.7`, `§3.4` (new files are kebab-case, named exports, exposed
  through barrels); `§3.2` (no new dependency); `§4.1`, `§4.2`; `§4.5` (the
  chart and its library load after first paint).
- `§2.5`: the two new chart files are `'use client'`. They use query data, the
  hide-amounts context, `next/dynamic` with `ssr: false` and recharts, which
  measures the DOM. Every other edited component is already a client component
  or stays a Server Component.
- Overrides: none. No `HARD` rule is touched.

## Solution shape

Line numbers are at `c6d36f5`. Implement after spec 242 merges (both edit
`settings/page.tsx`) and before spec 244 (tables), which this spec leaves alone.

### Slice A: Home Overview (items 1, 2, 3)

**Item 1, remove the freedom line.**

- `src/app/dashboard/(overview)/dashboard-overview.tsx`: remove the planner
  values, settings read and `latestSnapshot` use from `OverviewTab` (`:103-109`),
  the "Freedom projection unavailable" card (`:163-182`), its skeleton
  (`:184-191`) and `FreedomSummaryLine` (`:193-199`).
- `src/app/dashboard/(overview)/loading.tsx:34`: replace the `h-12` block with
  one the size of the new chart card.
- Delete `src/features/assets/components/freedom-summary-line.tsx`, its barrel
  export and `test/features/assets/freedom-summary-line.test.tsx`.
- Keep: `usePlannerValues` (used by `planner-reads.tsx:34`), `latestSnapshot`,
  `buildFreedomInput`, `freedomSummary` (used by `freedom-card.tsx:102`), the
  five server prefetches in `overview-prefetch.tsx` (the other Home tabs use
  them) and the publisher in `src/app/dashboard/layout.tsx:39`.

**Item 2, take-home against spending.**

Which figures exist today:

- Take-home without bonus: the planner's salary minus CPF
  (`salary-plan.ts:202-206`). It is a plan, not what was received.
- Take-home after CPF and tax: an annual estimate on Income
  (`netAfterCpfAndTax`, `salary/lib/tax-cpf.ts`). It needs a birth year and
  reliefs and has no monthly value.
- Take-home per recorded month: gross total minus employee CPF, already
  published to other tools (`investment-api/lib/view-cashflow.ts:70-105`). The
  chart uses this one.
- Spending: the Overview card uses `personalSpending`
  (`overview/components/latest-records.tsx:141-150`,
  `review/lib/monthly-review.ts:71-74`): your share of expenses, refunds taken
  off, transfers and card repayments at zero, insurance premiums left out
  (`expenses/constants.ts:65-67`).

Definitions, for each month `m` of the window:

- **Window:** the 12 calendar months before the current Singapore month, oldest
  first (the rule of `cashflowWindow`, `view-cashflow.ts:57-63`). The current
  month is excluded because a part month reads as money saved.
- **Salary recorded:** month `m` has a salary record with at least one line of
  type `salary`. A record with only a bonus or one-time line is not recorded.
- **Take-home(m)** = `record.total` (recurring + bonus + one-time) minus
  employee CPF for `m`. CPF for `m` = recorded-year CPF up to and including `m`
  minus the same up to the month before (`monthlyEmployeeCpf`), so both wage
  ceilings apply. Income tax is not deducted. If CPF is unknown or negative,
  take-home is not recorded.
- **Spending recorded:** month `m` has at least one expense that is a spending
  record (`isSpendingRecord`) of a counted type (`isCountedInExpenseTotals`).
  Transfers, card repayments or premiums alone do not count.
- **Spending(m)** = `buildMonthlyReview(m, [], [], counted).personalSpending`,
  where `counted` is filtered as at `latest-records.tsx:146-148`. A `null`
  result (a shared split exceeds its amount) means not recorded.
- **Insurance(m)** = sum of `ledgerEffect` over that month's insurance spending
  records (open decision 1).
- **Saved(m)** = Take-home(m) − Spending(m) − Insurance(m). Negative is shown as
  "Overspent". Worked in integer cents.
- A month is **complete** when salary and spending are both recorded.

Display:

- One card below At a glance, titled "Take-home vs spending". Header: "Saved"
  and the sum over complete months, with "N of 12 months recorded".
- Two bars per complete month: take-home, and spending including insurance.
  Tooltip (tap on a phone): take-home, spending, of which insurance when above
  zero, saved.
- An incomplete month has **no bars**, since one bar alone looks like everything
  saved or everything overspent. Its axis label carries a dash and its tooltip
  says "Not recorded" and which part is missing.
- No complete month: the card shows one sentence, "Record salary and expenses
  for a month to compare them.", and no chart.
- Amounts hidden: no chart, no axis, no tooltip; the card says "Show amounts to
  view this chart." and the saved total is masked and neutral.
- Loading: skeleton of the card's height. Salary or expense read failed with no
  data: compact error with Retry.

Modules:

- `src/features/salary/lib/take-home.ts` (new): `monthlyEmployeeCpf`, moved
  from `view-cashflow.ts`, plus `monthlyTakeHome(records, month)`. Exported from
  the salary barrel; `view-cashflow.ts` imports it.
- `src/features/salary/lib/cpf-estimate.ts`: the ceiling table ends at 2026
  (`salary/constants.ts:36-41`), so without a change every month from January
  2027 would read as not recorded. `estimateRecordedCpf` gains an opt-in that
  uses the newest known ceiling for later years, as the planner already does
  (`calculateMonthlyCpfForPlanning`, `tax-cpf.ts`). Only the chart opts in; the
  published view is unchanged.
- `src/features/overview/lib/take-home-series.ts` (new): pure function from
  salary records, expenses and current month to the 12 rows.
- `src/features/overview/components/take-home-chart.tsx` (new): the lazy
  boundary, `next/dynamic` with `ssr: false`, as `expense-chart.tsx` does.
- `src/features/overview/components/take-home-chart-content.tsx` (new): the
  card. Props: salary, expenses, their states and retry handlers, the same ones
  `LatestRecords` receives (`dashboard-overview.tsx:145-161`). It calls no query
  hook.
- `src/features/overview/index.ts`: export the chart.

It does not repeat Asset Trends (assets), Monthly Expenses (spending by
category, no income) or Salary Growth (pay, no spending).

**Item 3, grey "No expenses this month".** Cause: with no expenses,
`personalSpending` is `0`, so `spendDiff` is minus the average
(`latest-records.tsx:169-172`) and `deltaTone` returns `gain` (`:183-187`).
`spendDiff` is computed only when `expenseCount` is above zero, which makes the
tone neutral.

### Slice B: Spending Overview (items 4, 5)

**Item 4, equal heights.** Cause: `grid items-start`
(`spending-view.tsx:131-136`) lets each card take its own height.

- From `lg`, when someone owes: the row stretches, and the chart card alone
  sets its height (at least 320px, so the empty chart card does not crush the
  list). Who Owes You fills that height; its header and total stay put and the
  list scrolls inside (open decision 2). The owed list must not add to the row
  height.
- Below `lg`: stacked at natural height, no inner scroll, as now.
- Nobody owing: chart at full width, as now.
- Last row: `owed-summary.tsx:68` passes `border-b last:border-0` on top of
  the base `rounded-lg border` of `AccordionItem`
  (`components/ui/accordion.tsx`), so every row is boxed except the last, which
  also shifts by the border width. Remove the override and space the rows
  (`space-y-2`), so all are identical.

**Item 5, Review month on the tab row.** Today it has its own row
(`spending-view.tsx:122-130`).

- `src/components/widgets/page-views.tsx`: optional `action?: ReactNode`,
  rendered at the right end of the tab row, outside the scrolling tab group and
  its `role="group"`. Without it the markup is exactly as now, so Home, Wealth
  and Income do not change.
- `spending-view.tsx`: pass the button only when the view is `overview`.
- Width at 375px: the row has about 343px. The three tabs need about 280px and
  a labelled button about 150px, so below `sm` it is a 36px icon button named
  "Review month" (open decision 3). From `sm` it shows icon and label. These
  widths are estimates; the browser matrix measures them.
- "Directly below Add expense" holds from `sm` up. On a phone `PageHeader`
  already puts Add expense on the left, under the title
  (`components/widgets/page-header.tsx`); that is unchanged.

### Slice C: Wealth, Investments (item 6)

- `src/app/dashboard/wealth/wealth-view.tsx:167-169`: remove "The stocks you
  own, and each buy and sell". Other tabs keep their lines.
- `src/features/equity/components/portfolio-summary.tsx`: replace the three
  paragraphs (`:98-128`) with one line and an info button (`Popover`, so it
  opens on tap; accessible name "About these prices").

| State                                                   | Visible line                                                                                                                      |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Loading                                                 | "Checking prices…"                                                                                                                |
| Prices ready                                            | "Prices from 24 Dec, may be delayed"                                                                                              |
| Ready, provider gives no time                           | "Price date unknown, may be delayed"                                                                                              |
| Cached and waiting to refresh (`isStale`, not fetching) | the ready line plus "· waiting to refresh"                                                                                        |
| Check failed or a quote is missing                      | the existing warning, in warning colour: "Prices unavailable for some holdings. Incomplete market values and returns are hidden." |
| No holdings                                             | nothing                                                                                                                           |

- The date is the **oldest** provider quote, as today (`:62-68`), so an old
  price shows itself. Day first, Singapore time, `en-SG`: "24 Dec", with the
  year only when it is not the current one.
- Popover: last check time, oldest provider quote time (both like
  "25 Dec 2026, 6:04 am"), "Updating quotes…" while fetching, "SGD and USD are
  shown separately. Returns exclude dividends and currency movements."

### Slice D: Income, Tax & CPF (item 7)

`src/features/salary/components/salary-summary.tsx`. This replaces the line
placement of spec 236b and keeps its rule of one edit control.

- Remove the line above the cards (`:298-323`).
- In both cards the "Relief breakdown" row (`:141-146`) shows the total on the
  right: `summary.taxReliefs`, formatted like the rows below, "-$2,500.00". It
  is earned income relief + NSman + your saved reliefs, **without CPF**
  (`calculateTaxSummary`, `salary/lib/tax-cpf.ts`), and equals the closing row
  "Requested reliefs (excluding CPF)" (`:177-181`). CPF has its own Deductions
  row. It is the figure before the SGD 80,000 cap, as 236b defined.
- The first card (Estimated Annual) only has one small pencil at the right end
  of that row, named "Edit tax reliefs", opening `TaxReliefsDialog`. It is a
  sibling of the accordion trigger, never inside it; pressing it does not open
  or close the breakdown.
- Amounts hidden: total masked; the pencil does nothing, as Edit does now
  (`canReveal`), and "Show amounts before editing tax reliefs." stays.
- Non-resident: the row has no total and no pencil; opened, it says "No
  personal reliefs" as now.
- Profile or reliefs loading, failed, or profile incomplete: the existing single
  status card (`:252-293`), with no rows and no pencil.
- Unsupported estimate (`:325-336`): there are no rows, so for residents the
  "unavailable" card gets an "Edit tax reliefs" button. It is then the only
  edit control.

### Slice E: Settings (items 8, 9)

**Item 8.** `settings/_sections/profile-section.tsx:40-66`: `HouseholdRow`
returns nothing when the user has a household (locked or not). The "Set up
household" card stays for a user without one, and it must: the navbar hides its
Household link for them (`dashboard-navbar.tsx:43-47`), and the other links
(`planner-household.tsx`) show only to members. Apart from an invite link or an
old bookmark, this card is their way in. Pending and error still show nothing.

**Item 9.**

- `settings/sections.ts:5`: drop `help`. `resolveSection` then sends an old
  `?section=help` link to Profile, with no redirect entry.
- `settings/page.tsx`: drop the import, description and case (`:8`, `:25`,
  `:36-37`).
- Delete `settings/_sections/help-section.tsx`.
- No other source link points to it. The footer's Help link to `/#faq` is
  already on every dashboard page (`site-footer.tsx:14`,
  `dashboard/layout.tsx:46`), so nothing is added.

### Slices and tests

No file is shared between slices, so they can be built in any order.

| Slice | Source files                                                                                                                                                                                                                                                                                                   | Tests                                                                                                                      |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| A     | `dashboard-overview.tsx`, `loading.tsx`, `latest-records.tsx`, `features/overview/{lib/take-home-series.ts,components/take-home-chart*.tsx,index.ts}`, `features/salary/{lib/take-home.ts,lib/cpf-estimate.ts,index.ts}`, `view-cashflow.ts`, `features/assets/components/{index.ts,freedom-summary-line.tsx}` | new series and take-home tests; `latest-records`, `home-skeletons`, `overview-workflows`; delete `freedom-summary-line`    |
| B     | `spending-view.tsx`, `page-views.tsx`, `owed-summary.tsx`                                                                                                                                                                                                                                                      | `page-views`, `spending-view`                                                                                              |
| C     | `wealth-view.tsx`, `portfolio-summary.tsx`                                                                                                                                                                                                                                                                     | `equity-ui`, `wealth-page`                                                                                                 |
| D     | `salary-summary.tsx`                                                                                                                                                                                                                                                                                           | `salary-interactions`, `salary-relief-visibility`                                                                          |
| E     | `profile-section.tsx`, settings `page.tsx`, `sections.ts`, `help-section.tsx`                                                                                                                                                                                                                                  | `test/pages/settings-page.test.tsx` (drop the help mock and row; `help` falls back to Profile), `profile-section.test.tsx` |

## Out of scope

- Any other Overview card or chart, and any change to the At a glance figures
  other than the colour in item 3.
- Tables (spec 244) and the faults in spec 242.
- Income tax in take-home; new CPF ceiling values; CPF eligibility by
  residency or age (the chart assumes full rates, as Income and the published
  view do).
- A new age limit that calls a price "old".
- The phone position of page header buttons.
- Data model, migrations, encryption, server actions and dependencies.

## Acceptance

- [ ] `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test:ci`,
      `pnpm build` green
- [ ] A: Home Overview renders no financial freedom text, card or placeholder,
      including when the settings read fails; Freedom tab tests pass unchanged
- [ ] A: series tests: full month; bonus month; no salary; bonus-only record; no
      expenses; only transfers, repayments or premiums; invalid split; refunds
      above spending; current month excluded; January 2027 month has take-home
- [ ] A: published cashflow view tests pass unchanged
- [ ] A: incomplete months draw no bars; hidden amounts render no chart, axis or
      figure; the chart adds no query hook or server action
- [ ] A: "No expenses this month" is neutral when the 12-month average is above
      zero
- [ ] B: with a chart taller than the list and a list longer than the chart,
      both card boxes end level at 1280px; every owed row has the same border
- [ ] B: Review month shows on Overview only, keeps its accessible name, opens
      the sheet; `PageViews` without `action` renders as before
- [ ] C: one test per row of the state table; the removed sentence is absent
- [ ] D: exactly one "Edit tax reliefs" control in ready and unsupported states,
      none for non-residents; row total equals the closing row; the pencil does
      not toggle the accordion; hidden amounts mask the total
- [ ] E: member sees no Household card; non-member sees "Set up household";
      sections are Profile, Data, Advanced; `?section=help` shows Profile
- [ ] Manual browser matrix below
- [ ] Manual: Home timing check below
- [ ] Spec hash matches at impl PR time

### Browser matrix

The owner unlocks the vault; an agent never types the PIN. Each row in light and
dark, amounts shown and hidden.

| Screen                            | 375px                                                    | 1280px                                  |
| --------------------------------- | -------------------------------------------------------- | --------------------------------------- |
| Home Overview                     | chart fits, labels do not overlap, tap tooltip           | tooltip, incomplete month               |
| Spending Overview                 | tab row on one line with no sideways scroll, icon button | equal heights, button below Add expense |
| Wealth Investments                | one line and info button, popover on screen              | same                                    |
| Income Tax & CPF                  | total and pencil fit the row                             | both cards' rows line up                |
| Settings Profile and section list | three sections                                           | three sections                          |

### Home timing check

On the same account, device and network, before (`main`) and after, reload Home
three times with the vault unlocked and record in this spec: document duration,
time until At a glance shows figures, server-action POSTs after paint, layout
shift and JavaScript transferred (specs 225, 234).

- [x] No extra server-action POST
- [x] At a glance is no later than before beyond run-to-run noise
- [ ] Layout shift no worse than before
- [x] The chart code arrives in its own chunk after first paint

Recorded on 2026-12-27. Before is the spec 242 release (`4ac41e3`), after is
this spec on top of it (`5e6a3d9`). Local production builds of both, up at the
same time, on a throwaway local account with 13 salary months and 78 expenses,
headless Chrome, browser cache off. After 2 warm-ups per build, 15 reloads each,
alternating, at each width. Times are medians, with the middle half in brackets.

| Figure, 1280px            | Before           | After            |
| ------------------------- | ---------------- | ---------------- |
| Document duration         | 317 ms (286-335) | 312 ms (265-328) |
| First contentful paint    | 240 ms (226-254) | 248 ms (226-264) |
| At a glance figures       | 263 ms (248-282) | 257 ms (242-269) |
| Chart bars drawn          | no chart         | 518 ms (458-544) |
| POSTs (server actions)    | 13               | 13               |
| Reloads with layout shift | 0 of 15          | 1 of 15 (0.0006) |
| JavaScript transferred    | 623 kB, 27 files | 737 kB, 32 files |

| Figure, 375px             | Before           | After            |
| ------------------------- | ---------------- | ---------------- |
| Document duration         | 309 ms (295-463) | 306 ms (298-333) |
| First contentful paint    | 252 ms (208-370) | 232 ms (212-266) |
| At a glance figures       | 242 ms (231-508) | 246 ms (236-301) |
| Chart bars drawn          | no chart         | 512 ms (471-651) |
| POSTs (server actions)    | 13               | 13               |
| Reloads with layout shift | 0 of 15          | 0 of 15          |
| JavaScript transferred    | 623 kB, 27 files | 737 kB, 32 files |

At a glance, paired by round, was 4 ms earlier after at 1280px and 10 ms earlier
at 375px (medians): no difference beyond noise. The chart chunk was requested
after first paint in all 30 measured reloads.

Layout shift is left unticked. A further 20 reloads of each build at 1280px
shifted 3 times after and never before: the footer moved down about 15px some
700 ms into the load, a score of 0.0006. The chart card and its placeholder are
both 394px tall there, and what moves the footer is not identified.

## Risk & reversibility

- **Blast radius:** display only. The one calculation risk is the chart's saved
  figure. A part-recorded month (a few expenses entered) still counts as
  recorded and overstates savings; the app cannot tell. `monthlyEmployeeCpf`
  moving must not change the published view.
- **Reversibility:** each slice reverts with git. No data changes.
- **Backout plan:** revert the slice's commit and redeploy.

## Open questions

- [x] Q: Should the Home chart count insurance premiums as money spent?
      Recommended: yes, so "saved" is not flattered and matches the savings rate
      Fynfo already publishes; the tooltip shows the insurance part. The
      "Spending this month" card stays without it, so the two can differ.
      — Owner: Clarence — A: Recommended yes, insurance counts as spending. (accepted with approval, 2026-12-26)
- [x] Q: When Who Owes You is longer than the chart on desktop, should the list
      scroll inside its card (recommended), or should both cards grow taller?
      — Owner: Clarence — A: Recommended: the list scrolls inside its card. (accepted with approval, 2026-12-26)
- [x] Q: On a phone, may Review month be just its icon so it fits beside the
      tabs (recommended)? The other choice is a full button on its own row, as
      today. — Owner: Clarence — A: Recommended yes, icon only on a phone. (accepted with approval, 2026-12-26)

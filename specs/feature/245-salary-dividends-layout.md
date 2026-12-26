---
id: 245
slug: salary-dividends-layout
area: feature
status: approved # draft | approved | shipped | superseded
author: claude (Sonnet 5.6)
created: 2026-12-26
approved: 2026-12-26 # YYYY-MM-DD, set on approval
shipped: # YYYY-MM-DD, set on impl merge
impl_pr: # link to impl PR, set on shipped
supersedes: 039 and 222, in part (see "Decisions this changes")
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

# Spec 245: Simpler Salary and Dividends pages

## What changes on screen

**Income, Salary**

- Three cards: **Monthly salary**, **Take-home after CPF**, **This year so far**.
  The "Est. Annual" and "Est. Tax" cards go. Tax & CPF already shows both.
- Months read `Dec 2026`.
- The chart shows monthly bars only: salary, bonus, one-time. The rising total
  line and the right-hand scale go.
- The table has Month, Salary, Extras, Total, then edit and delete. Tap a month
  to see its lines. "Salary changed" now explains itself when tapped.

**Wealth, Dividends**

- Top to bottom: **Last 12 months**, **Monthly average**, **All time**; a chart
  by year; a table by stock; the list of payments.
- The word is "Dividends" everywhere, never "Distributions".
- "Yield on cost" becomes **Yearly return**, with one line under the heading
  saying what it means.
- The exchange-rate note sits behind an info button. If the rate fails, a warning
  stays on the page and converted figures are hidden, as today.
- Stocks you hold that paid nothing in the last 12 months are named in one line
  under the stock table. Today they vanish without a word.

Your choices are under Open questions.

## Problem

Owner, 2026-12-26: "improve the uiux for income-salary and weatlh-dividend
page", judged by "simple sleek clean and minimalist. we shouldnt have so many
different places for the same thing." Salary repeats two tax figures from the
next tab, draws a running total over monthly pay on a second scale, and explains
"Salary changed" only on mouse hover. Dividends buries its figures in a card
subtitle, mixes two names for one thing and drops stocks silently.

## Constitution check

- Satisfies: `§2.4` (no page gains a data fetch), `§2.6` (the salary barrel keeps
  its exports; the equity barrel loses only `DividendSummary`), `§2.7` (named
  exports), `§3.2` (no inline styles, the info button uses the existing
  `components/ui/popover.tsx`), `§3.4` (file names), `§4.1`, `§4.3`, `§4.4`
  (gates, no suppressions), `§4.2` (tests below).
- `§2.5`: **no new `'use client'` and no new client file.** Every component
  edited is already a client component because it holds state or reads the
  hidden-amounts hook.
- Overrides: none. No `HARD` rule changes; no encryption, action, API, data model
  or stored-value change; no new dependency; no migration; no protected file.

## Solution shape

Paths are under `src/` unless noted. Line numbers are at `c6d36f5`.

### Build order

240, spec 241's helpers, 242, 243, 244, then this spec.

- **243** defines take-home pay and adds `monthlyTakeHome`. It is a draft (`c0df3f5`, branch
  `spec/243-overview-spending-layout`); if its definition changes, this one
  **must change with it**. This spec adds no second CPF calculation.
- **244** owns how tables look (frame, alignment, cents, `Dec 2026`, edit and
  delete buttons, sort headers, 44px). This spec decides only columns, their
  order and their words.
- **242** edits `app/dashboard/income/page.tsx`; this spec does not.

### Decisions this changes

- **039** (UI section, `specs/feature/039-dividend-tracking.md:104-108`): the
  "Distributions" section and the "Yield on cost" wording are renamed and
  reordered. The yield calculation is unchanged.
- **222** (`specs/feature/222-product-simplification.md:93`, `:174`): the
  `DividendBreakdownPanel` it kept is deleted, since nothing renders it. The
  salary summary cards drop from four to three.
- **228 D8** (`specs/feature/228-ia-revision.md:185`): unchanged. Salary and Tax &
  CPF stay as tabs.
- **236** (`specs/feature/236-wealth-journal-income-clarity.md:59`): unchanged. The
  tab is still called Dividends.
- **042**: Scan is unchanged apart from its wording.

### Slice A: Income, Salary

**Cards** (`features/salary/components/salary-summary-cards.tsx`). Today: Current
Salary (`:53-59`), Est. Annual (`:60-76`), Est. Tax (`:77-117`), YTD Income
(`:118-136`). The raw id is the first hint (`:58`). The only caller is
`app/dashboard/income/income-view.tsx:69-73`, which passes `compact`, so the
`compact` and `profile` props go and the cards are always compact. The cards stop
calling `useSalaryYtdStats`, which stays for Tax & CPF and publishing.

Let **latest month** be the newest record with at least one line of type
`salary` (243's "salary recorded"). Today a bonus-only newest month shows a
salary of zero.

| Card                | Value                                                                 | Hint                           |
| ------------------- | --------------------------------------------------------------------- | ------------------------------ |
| Monthly salary      | `recurring` of the latest month (all employers)                       | `Dec 2026`                     |
| Take-home after CPF | `monthlyTakeHome(records, latest month)` from 243                     | `Dec 2026 · before income tax` |
| This year so far    | sum of `total` over this calendar year's records (before CPF, as now) | `12 months recorded in 2026`   |

- **Take-home is 243's definition:** that month's `total` (salary + bonus +
  one-time) minus employee CPF for that month. Income tax is not deducted. CPF
  for a month is the recorded-year CPF up to and including it minus the same up
  to the month before (`monthlyEmployeeCpf`, today
  `features/investment-api/lib/view-cashflow.ts:70-90`). Years past the CPF
  ceiling table (`features/salary/constants.ts:36-41`, ends 2026) use the newest
  known ceiling, through the opt-in 243 adds. 243 says only its chart opts in;
  this card must too, or 2027 would show no figure. So the opt-in belongs in
  `monthlyTakeHome`, and published figures stay unchanged.
- When that month has bonus or one-time pay, the hint adds `· includes extras`
  (open question 1).
- No month with salary: the first two cards show `—` with `No records`. CPF
  cannot be worked out: `—` with `Can't estimate CPF for Dec 2026`. No record
  this year: `—` with `No records for 2026`.
- Month hints use `formatRecordedMonth` (`lib/utils/month.ts`). Money is whole
  dollars, masked while amounts are hidden.
- The bonus and one-time split leaves the year hint; the table shows it.
- Layout: one column below `sm`, three across from `sm`.

**Chart** (`features/salary/components/salary-chart-content.tsx`). Remove the
`cumulative` field (`:46`, `:52-60`), its label (`:38`), the right axis
(`:140-148`) and the line (`:177-186`), and use a `BarChart` with one axis.
Stacked bars, legend and tooltip stay. The description reads "Salary, bonus and
one-time pay by month". The loading placeholder height does not change.

**Table** (`features/salary/components/salary-table.tsx`, headers `:178-183`).

| Column  | Content                               |
| ------- | ------------------------------------- |
| Month   | expand button; "Salary changed" badge |
| Salary  | `recurring`                           |
| Extras  | `bonus + oneTime`, `—` when zero      |
| Total   | `total`                               |
| Actions | edit, delete, as now                  |

- Line rows keep type, employer or label, and amount under Total (`:241-256`).
- The badge's only explanation is a `title` (`:216-223`), which touch screens
  never show. The badge moves inside the expand button (under the month below
  `sm`), so tapping it opens the row. The first line of an opened changed month
  reads "Salary amount or employer differs from Nov 2026." The `title` goes. The
  expand button is at least 44px on a coarse pointer.
- `salaryChangedMonths` (`:56-72`) compares with `records[i - 1]`, so the month
  after a bonus-only month is always flagged. It must compare with the previous
  month that has a salary line, and that is the month the sentence names.
- Paging (10 by default), newest first, delete confirmation, the hidden-amounts
  notice and disabled buttons, and the empty state do not change.

**Skeleton** (`app/dashboard/income/income-skeleton.tsx`): three card
placeholders in the new grid.

### Slice B: Wealth, Dividends

`features/equity/components/distributions-section.tsx` keeps its file and export
name. The outer card and its title and subtitle (`:80-91`) go. Scan and Add sit
on one row at the top, right-aligned, both at least 44px on a coarse pointer.
Below it, in this order:

1. **Warning or info button.** Rate unusable and a USD payment exists: visible
   text "Exchange rate unavailable. Totals and the chart are hidden; your
   payments are listed below." USD payments converted: an info button (44px,
   named "About these totals") beside the figures, opening "Totals in SGD use
   today's exchange rate, not the rate on each payment date." SGD only: neither.
2. **Three figures**, whole dollars, masked when hidden, not rendered when the
   rate is unusable:

   | Figure          | Definition (`lib/dividend-metrics.ts`, `lib/dividend-breakdown.ts`)                   |
   | --------------- | ------------------------------------------------------------------------------------- |
   | Last 12 months  | `dividendSummary(...).trailing12m`: payments dated after today minus 1 year, to today |
   | Monthly average | `averageMonthlyTTM(trailing12m)`, that is last 12 months divided by 12                |
   | All time        | `dividendSummary(...).totalToDate`: every payment dated today or earlier              |

   USD amounts are converted at the current rate; "today" stays the UTC date, as
   at `distributions-section.tsx:59` (spec 241 keeps it). "All time" leaves out
   future-dated payments, which today's subtitle total includes.

3. **By year:** `DividendIncomeChart`, unchanged data (years that had payments).
4. **By stock:** `YieldOnCostTable` under that heading, with the line "Yearly
   return: the last 12 months of dividends as a share of what you paid for the
   shares you hold." Columns: **Stock**, **Last 12 months**, **Yearly return**.
   Calculation, sorting (default: return, highest first) and "Calculation
   unavailable" for stocks that need a missing rate stay.
5. **Payments:** `DividendTable` under that heading. Columns: Date, **Stock**
   (was Ticker), Amount (in its own currency), Actions. Newest first; paging,
   edit and delete stay.

**Held stocks with no dividends.** `yield-on-cost-table.tsx:94` drops them. They
stay out of the table, and one muted line below it reads "No dividends in the
last 12 months: ABC, XYZ." (alphabetical; names are not amounts, so it stays
while amounts are hidden). If every held stock is in that line, only the line
shows, with no table. With no held stocks at all, the By stock part is not
rendered; this replaces the "No yield-on-cost yet" state (`:118-127`). Stocks no
longer held are not listed, as now, though their payments count in the three
figures.

**States.** Loading and error are unchanged apart from wording ("Loading
dividends…", "Couldn’t load dividends"). No payments at all: Scan, Add and one
empty state, "No dividends recorded yet"; no figures, chart or stock table. Scan
stays disabled without trades. Payments older than 12 months: the figures show
zero where true.

**Wording.** "Distribution(s)" becomes "dividend(s)" in every visible string,
accessible name and toast:

- `features/equity/components/distributions-section.tsx` (`:84`, `:110`, `:114`,
  `:121`, `:128-129`)
- `features/equity/components/dividend-table.tsx` (`:45`, `:56`, `:63`, `:69`,
  `:79-81`, `:99-100`, `:138`)
- `features/equity/components/dividend-form.tsx` (`:192-328`)
- `features/equity/components/dividend-scan-dialog.tsx` (`:106-233`)
- `features/equity/components/dividend-income-chart-content.tsx` (`:34`, `:67`)
- `features/search/constants.ts:9`

File, component and search-key names keep their spelling.

`dividend-income-chart-content.tsx` also loses its `years` prop (`:22-23`,
`:37-44`), and `incomeForRecentYears` (`lib/dividend-metrics.ts:42-60`) goes:
the only caller passing `years` is `dividend-summary.tsx:161-165`, deleted in
slice C.

### Slice C: remove the unrendered Home summary

`DividendSummary` was Home's. Nothing in `src/app` imports it. All its figures
that are still wanted come from the lib functions slice B calls, so no component
code is reused.

| Delete                                                                             | Proof of no other consumer                                                        |
| ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `features/equity/components/dividend-summary.tsx` and its barrel line              | only `components/index.ts:2` and `test/features/equity/dividend-summary.test.tsx` |
| `features/equity/components/dividend-breakdown-panel.tsx`                          | only `dividend-summary.tsx:24`, `:177`                                            |
| `features/equity/components/dividend-monthly-chart.tsx`, `-chart-content.tsx`      | only `dividend-summary.tsx:26`, `:168` and each other                             |
| `currencySplit`, `CurrencySplit` in `lib/dividend-breakdown.ts`                    | `dividend-summary.tsx`, the panel, `dividend-breakdown.test.ts`                   |
| `incomeForRecentMonths`, `MonthlyIncome` in `lib/dividend-breakdown.ts`            | the monthly chart content and `dividend-breakdown.test.ts`                        |
| `test/features/equity/dividend-summary.test.tsx` and the two functions' test cases | test only the items above                                                         |

**Kept**, because something else calls them: `dividendSummary`,
`averageMonthlyTTM`, `expenseCoverage`, `topTickerShares`, `forwardEstimate`,
`trailingTwelveMonthChange`, `trailing12MonthSGD`, `incomeByYear`, `totalSGD`
(consumers include `features/investment-api/lib/view-portfolio.ts:218-221`,
`:349`, `features/assets/hooks/use-freedom-inputs.ts:186-187` and
`features/assets/lib/{dividend-coverage,freedom-projection}.ts`).

Spec 241 edits `dividend-breakdown-panel.tsx:111` and removes `formatUSD`, whose
one caller that line is. Built after 241, this slice deletes the edited panel and
`formatUSD` stays removed.

### Slices

No file is shared between slices. A is independent. **C is built before B**,
because `dividend-summary.tsx` still passes the `years` prop B removes.

| Slice | Source files                                                                                                                                                                                                                            | Tests (`test/`)                                                                                                                                                                                       |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A     | `app/dashboard/income/{income-view,income-skeleton}.tsx`, `features/salary/components/{salary-summary-cards,salary-chart-content,salary-table}.tsx`                                                                                     | `features/salary/{multi-income-ui,salary-interactions}`, `features/privacy/salary-visibility`, `features/assets/chart-interactions`, `features/month-record-compatibility`, `pages/income-page`       |
| C     | the files deleted above, `features/equity/components/index.ts`, `features/equity/lib/dividend-breakdown.ts`                                                                                                                             | `features/equity/{dividend-summary,dividend-breakdown}`                                                                                                                                               |
| B     | `features/equity/components/{distributions-section,dividend-table,dividend-form,dividend-scan-dialog,dividend-income-chart-content,yield-on-cost-table}.tsx`, `features/equity/lib/dividend-metrics.ts`, `features/search/constants.ts` | `features/equity/{equity-ui,distribution-readiness,dividend-income-chart,dividend-metrics,dividend-form-lifetime,dividend-scan-readiness}`, `features/privacy/equity-visibility`, `pages/wealth-page` |

## Out of scope

- Tax & CPF tab, the salary form, relief editing, the add menu on Wealth.
- Table styling (244), amount formatting helpers (241).
- Any change to CPF, tax, holdings or yield maths, to published investment API
  figures, or to stored data.
- CPF eligibility by residency or age; income tax in take-home.
- Listing sold stocks, a monthly dividend chart, forecasts.

## Acceptance

- [ ] `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test:ci`,
      `pnpm build` green
- [ ] A, cards: exactly three, with the labels above; a bonus-only newest month
      leaves salary and take-home on the older salary month; a bonus month's
      take-home equals total minus that month's CPF and says "includes extras";
      a January 2027 month has a figure; hints read `Dec 2026`; hidden amounts
      mask all three; no records shows the empty hints
- [ ] A, chart: three bar series, no line, no second axis, no "Cumulative Total"
- [ ] A, table: headers Month, Salary, Extras, Total, Actions; Extras is bonus
      plus one-time; line rows unchanged; the changed-month sentence appears on
      tap and names the compared month; a month after a bonus-only month with
      the same salary is not flagged; paging, edit, delete and hidden-amount
      behaviour unchanged
- [ ] B: order is figures, by year, by stock, payments; each figure matches its
      definition, including a future-dated payment and a sold stock
- [ ] B: info button shows the rate sentence only when USD converted; a failed
      rate shows the warning, no figures and no chart, payments still listed
- [ ] B: held stocks without dividends are named; the all-named and no-holdings
      cases behave as described; sorting works
- [ ] B: no visible string, accessible name or toast contains "istribution"
- [ ] B: add, edit, delete, Scan, loading, error and empty states work
- [ ] C: a search of `src` and `test` for the deleted names finds nothing;
      publishing, coverage and freedom tests pass unchanged
- [ ] No new dependency, migration, `'use client'` or suppression
- [ ] Manual: the matrix below; no sideways page scroll at 375px (a wide table
      scrolls inside its frame); new or touched controls at least 44px on touch
- [ ] Spec hash matches at impl PR time

| Screen                                      | 375 light | 375 dark | 1280 light | 1280 dark | Amounts hidden |
| ------------------------------------------- | --------- | -------- | ---------- | --------- | -------------- |
| Income: cards and chart                     | [ ]       | [ ]      | [ ]        | [ ]       | [ ]            |
| Income: table, opened changed month         | [ ]       | [ ]      | [ ]        | [ ]       | [ ]            |
| Dividends: figures, info button, chart      | [ ]       | [ ]      | [ ]        | [ ]       | [ ]            |
| Dividends: by stock with the no-payers line | [ ]       | [ ]      | [ ]        | [ ]       | [ ]            |
| Dividends: payments, add, Scan              | [ ]       | [ ]      | [ ]        | [ ]       | [ ]            |
| Dividends: empty, and rate unavailable      | [ ]       | [ ]      | [ ]        | [ ]       | [ ]            |

## Risk & reversibility

- **Blast radius**: display on two tabs and deletion of unrendered code. No data.
- "Est. Annual" showed even with an incomplete profile; the Tax & CPF estimate
  needs one. Such a user loses that projection until the profile is filled in.
- Take-home assumes full employee CPF rates whatever the residency or age, as 243
  and the published figures do.
- **Reversibility**: a single git revert; no migration.
- **Backout plan**: revert the implementation commit.

## Open questions

Recommended answers are given; approving the spec accepts them unless you say otherwise. The owner
approved on 2026-12-26 ("Approve 245"), which accepts the recommended choice for all three.

- [x] Q1: In a month with a bonus, should "Take-home after CPF" include it?
      Including it matches the Home chart from spec 243, but the card can then be
      far above your monthly salary. Proposed: include it and say "includes
      extras". — Owner: Clarence — A: Recommended: include it and say "includes extras". (accepted with approval, 2026-12-26)
- [x] Q2: Stocks you hold that paid nothing in the last 12 months: one line of
      names under the table (proposed), or a row each showing zero? — Owner:
      Clarence — A: Recommended: one line of names. (accepted with approval, 2026-12-26)
- [x] Q3: Is "Yearly return", with its one-line explanation, clear enough for
      what was "Yield on cost"? It counts dividends only, not price changes.
      — Owner: Clarence — A: Recommended: yes, "Yearly return" with its line. (accepted with approval, 2026-12-26)

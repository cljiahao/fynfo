---
id: '216'
slug: view-cashflow
area: security
status: shipped # draft | approved | shipped | superseded
author: Claude Code
created: 2026-12-12
approved: 2026-12-12 # Clarence, in conversation: "approved 216-218, go with your suggestions"
shipped: 2026-12-12
impl_pr: https://github.com/cljiahao/fynfo/pull/111
supersedes:
depends_on: '215'
constitution_satisfies:
  - '§1.1'
  - '§2.1'
  - '§2.2'
  - '§2.3'
  - '§5.1'
  - '§5.1a'
  - '§5.2'
  - '§6.3'
constitution_overrides: []
---

# Spec 216: The `cashflow` sealed view

## Problem

Atlas can now read `planning` (spec 215) but still cannot see where the owner's money goes each
month. To judge whether a plan is affordable it needs take-home pay, spending by category, fixed
commitments and whether spending is creeping up. Fynfo already computes all of these for the
salary planner and the expenses page, so Atlas asking the owner to retype them is pure friction.

Depends on spec 215 shipping: the views table, route, RPCs, registry, publisher and
"Add preset scopes" flow are reused unchanged. Nothing here works without them.

## Constitution check

- Satisfies: `§2.1` (sealed per caller with the existing sealed box, in an unlocked session only),
  `§2.2` (no new route; `GET /api/v1/views/cashflow` is the 215 route with a new name), `§2.3`
  (publish goes through 215's `publishInvestmentViews`: identity, then vault), `§5.1` (no new key
  material), `§5.2` (no new table; the migration only widens CHECKs and scope lists), `§6.3`
  (forward-only, additive migration), `§1.1`/`§5.1a` (household figures come only from
  `useHouseholdPlan()`, the caller's own share, as in 215; the shared household ledger is not
  read, see "Household" below).
- Overrides: none.
- Widening: this publishes monthly income, CPF and spending by category to callers granted
  `view:cashflow:read`. Owner approval of this spec is approval of that widening (Q1).

## Solution shape

### A. Plaintext (all SGD, money `-MAX_MONEY..MAX_MONEY` unless noted, `MAX_MONEY` from

`publish-payload.ts`)

```
{ v: 1, as_of: YYYY-MM-DD,
  months?: [{ month: YYYY-MM,
              income?:   { gross, one_time, cpf_employee, net },          // all >= 0
              spending?: { total, insurance, by_category: { <ExpenseType>: amount } },
              savings_rate_pct? }],                              // exactly 12, oldest first
  totals_12m?:  { income_net, spending, insurance, savings_rate_pct, months_counted },
  trend?:       { avg_12m, months_12m, avg_3m, months_3m, drift_pct? },
  anomalies?:   { month, categories: [{ category, amount, baseline_median, excess }] },
  commitments?: [{ name, category, monthly, preferred_day, start_month, end_month,
                   this_month: 'confirmed'|'skipped'|'planned'|'due' }],
  owed_to_me?:  amount,                                                   // >= 0
  household?:   { budgets_monthly, goals_monthly } }                      // >= 0
```

Every key is optional and absent means "unknown", never zero (215's rule). Within a present
`spending`, `by_category` always lists all 14 `EXPENSE_TYPES`, so a `0` there is a real zero.

- **Window**: the 12 full calendar months before `as_of`'s month, in `Asia/Singapore` (the same
  calendar `buildExpenseChart` and `buildExpenseAnomalyReview` use). The current partial month is
  never included.
- **`income`**: from `useSalaryRecords()` (`SalaryData`: `recurring`, `bonus`, `oneTime`,
  `total`). `gross` = `total`; `one_time` = `oneTime`. `cpf_employee` is the month's increment of
  `estimateRecordedCpf` (`salary/lib/cpf-estimate.ts`) over that calendar year's records up to and
  including the month, minus the same up to the previous month, so the annual AW ceiling and the
  per-employer OW ceiling apply exactly as on the salary page. `net` = `gross - cpf_employee`
  (one-time lines carry no CPF, as `estimateRecordedCpf` already assumes). Absent for a month with
  no salary record, and absent when `estimateRecordedCpf` returns `null` (for example a year past
  `CPF_ORDINARY_WAGE_CEILINGS`). Net is **before income tax**: fynfo does not record tax paid, and
  the tax view (spec 218) covers the estimate.
- **`spending`**: owner's own ledger (`useExpenses()`), each record through `isSpendingRecord` and
  `ledgerEffect` (`expenses/lib/utils.ts`), exactly as `buildExpenseChart` does. So:
  - **Transfers and card repayments** (spec 210 `kind`) contribute nothing.
  - **Refunds** subtract from their own category; a category or month may go negative.
  - **Split expenses** count only the owner's share (gross minus others' splits).
  - `total` sums types where `isCountedInExpenseTotals` is true, so it matches
    `calcRecentAvgExpense` and the planner; `insurance` is reported beside it, not inside it.
  - Absent for months before the first spending record ever; after that, a quiet month is `0`
    (the same rule `recentMonthlyAverage` uses). Absent for the whole view if
    `buildExpenseChart` would return `null` for the same data (invalid history).
- **`savings_rate_pct`** = `(net - total - insurance) / net * 100`, only when both `income` and
  `spending` are present and `net > 0`; may be negative. This is the realised rate; the
  planner's `plannedSavingsRatePct` is a planned rate and is not used. `totals_12m` sums only
  months where both are present (`months_counted`), and is absent when that is 0.
- **`trend`**: `calcRecentAvgExpense(expenses, now, 12)` and
  `calcRecentAvgExpense(expenses, now, EXPENSE_TREND_WINDOW_MONTHS)`; `drift_pct` is
  `computeExpenseDriftPct({ override: null, recentAvg, recentShort })` from
  `assets/hooks/use-freedom-inputs.ts`, the same call the planner uses for its trend label. It is
  absent when that returns `null` (under 3 months of data). The per-browser expenses override is
  deliberately not applied: Atlas sees measured spending, not the owner's planning figure.
- **`anomalies`**: `buildExpenseAnomalyReview(expenses, lastFullMonth, currentSgMonth)`;
  `categories` lists its `suggestions` (cents converted to dollars). Absent unless the review is
  `ready`; `categories: []` means it ran and found nothing.
- **`commitments`**: from `getRecurringRulebook()` (`recurring-expenses`), templates not
  archived, with `occurrenceState(template, currentMonth, today)` other than `inactive`; at most
  50 (`RECURRING_LIMITS.templates`). `monthly` = `cents / 100`; `name` ≤ 80 (existing limit).
  Confirmed occurrences are already saved as ledger expenses (the receipt's `expense`), so
  commitments describe what is fixed and are **never added on top of** `spending`.
- **`owed_to_me`**: sum of `totalOwed` from `buildPersonGroups` (`expenses/lib/owed.ts`), the
  unsettled split shares others owe the owner. Person names are not published.
- **Household**: the shared household ledger (`household/lib/shared-spending.ts`, under `K_h`)
  is **not** included: reading it would decrypt new household data for the publisher, which 215
  avoided. Only `HouseholdPlan.budgetsMonthly` and `goalsMonthly` from `useHouseholdPlan()`
  (already the owner's share) are published, with the same absent rule as 215's `goals`.
- **Size**: worst case (12 full months, 50 commitments with 80-character names) is about 20 KB
  of plaintext, well under the 65,536-character `sealed` CHECK after sealing. A test seals the
  worst case and asserts it fits; if `commitments` alone would overflow, the key is omitted.

### B. Files

- `src/lib/api-v1/views.ts`: add `'cashflow'` to `VIEW_NAMES` with its strict
  Zod schema and scope `view:cashflow:read`.
- `src/features/investment-api/lib/view-cashflow.ts` (new): pure `buildCashflowView(inputs)`.
  Only new arithmetic: the per-month CPF increment and the realised savings rate. Unit-tested.
- `src/features/investment-api/hooks/use-publish-on-unlock.ts`: build `cashflow` once salary,
  expenses and the rulebook have settled; same dedup key and retry as 215.
- `src/features/investment-api/actions/publish-views.ts`: accept `cashflow?`.
- `src/features/investment-api/schemas/callers-schemas.ts`: `atlas` preset gains
  `view:cashflow:read`. Ballast and Acciaux unchanged.
- `src/integrations/services/invest-api-rpc.ts`: add the scope to `SCOPE`.
- New read-only hook `useRecurringRulebookQuery` in `recurring-expenses/hooks/` (a `useQuery`
  over `getRecurringRulebook`; the existing `useRecurringRulebook` is an editor state machine).
- Barrel exports (no behaviour change): `estimateRecordedCpf` from `@/features/salary`;
  `buildPersonGroups`, `buildExpenseAnomalyReview`, `EXPENSE_TYPES` from `@/features/expenses`;
  `computeExpenseDriftPct`, `EXPENSE_TREND_WINDOW_MONTHS` from `@/features/assets`;
  `occurrenceState` and the new hook from `@/features/recurring-expenses`.
- Migration `20261212000216_invest_view_cashflow.sql`: recreate `invest_views_view_check` as
  `view IN ('planning', 'cashflow')`; add `view:cashflow:read` to
  `invest_api_callers_scopes_check`, `invest_api_keys_scopes_check`, and the allowed lists in
  `invest_api_create_caller` and `invest_api_add_caller_scopes` (same pattern as 206 and 215).
  `invest_api_publish_view` needs no change: it already derives the scope from the view name.
- Docs: `docs/api/v1.md` gains the `cashflow` shape, the window and sign conventions, and the
  "net is before tax" note.

## Out of scope

- Income tax paid or withheld, dividends or other investment income (217), employer CPF.
- The household shared ledger and any other member's figures.
- The per-browser expenses override; any new owner input; changes to `ledgerEffect`,
  `calcRecentAvgExpense`, `computeExpenseDriftPct`, the anomaly heuristic or the planner.
- More than 12 months of history; per-record or per-merchant detail; split person names.
- Views 217–219.

## Acceptance

- [ ] `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test:ci`, `pnpm build` green.
- [ ] Builder tests: window is 12 full SGT months; a transfer and a card repayment change
      nothing; a refund lowers its category; a split counts the owner's share only; insurance is
      outside `total` but in `by_category`; a month with no salary record has no `income`; per-
      month CPF increments sum to `estimateRecordedCpf` for the year, including a bonus that hits
      the AW ceiling; `savings_rate_pct` absent when `net <= 0`; `drift_pct` equals
      `computeExpenseDriftPct` for the same inputs and is absent under 3 months.
- [ ] Commitments: archived, disabled and out-of-range templates excluded; amounts not added to
      `spending`. `owed_to_me` equals the sum of `buildPersonGroups(...).totalOwed`.
- [ ] Schema strictness and bounds; worst-case payload seals to ≤ 65,536 characters.
- [ ] Migration test or local apply: `cashflow` accepted by the view CHECK; publish refuses a
      caller without `view:cashflow:read`; the scope is accepted by both scope CHECKs.
- [ ] Route test: `GET /api/v1/views/cashflow` with only `view:planning:read` → 403.
- [ ] Manual: after "Add preset scopes" and a new Atlas key, the view opens and its months agree
      with the expenses chart and the salary table for the same months.
- [ ] Spec hash matches at impl PR time.

## Risk & reversibility

- **Blast radius**: a stolen Atlas key also reveals 12 months of income, CPF, category spending,
  commitment names and owed totals until revoked. Ballast sees nothing new.
- **Reversibility**: code is a git revert. The migration only widens CHECKs and lists.
- **Backout plan**: revert the impl PR; stored `cashflow` rows stop being served with the
  route's registry entry gone. To withdraw the scope, re-register Atlas (scopes are add-only).

## Open questions

Resolved 2026-12-12 by Clarence ("approved 216-218, go with your suggestions"):

- [x] Q1: Publish monthly income, CPF and spending by category to callers granted
      `view:cashflow:read`? — A: yes.
- [x] Q2: Publish recurring commitment names (like goal names in 215), or category only? — A: yes, names are published.
- [x] Q3: Leave the household shared ledger out (owner's share of budgets/goals only)? If the
      owner also logs household bills in the personal ledger, including both would double count. — A: yes, the household ledger is left out.
- [x] Q4: Savings rate subtracts insurance as an outflow (unlike the planner's `total`)? — A: yes, insurance counts as an outflow.
- [x] Q5: Approve the migration under AGENTS.md §5? — A: yes.

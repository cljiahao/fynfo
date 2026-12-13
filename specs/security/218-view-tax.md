---
id: '218'
slug: view-tax
area: security
status: shipped # draft | approved | shipped | superseded
author: Claude Code
created: 2026-12-12
approved: 2026-12-12 # Clarence, in conversation: "approved 216-218, go with your suggestions"
shipped: 2026-12-13
impl_pr: https://github.com/cljiahao/fynfo/pull/113
supersedes:
depends_on: '215'
constitution_satisfies:
  - '§1.1'
  - '§1.2'
  - '§2.1'
  - '§2.2'
  - '§2.3'
  - '§5.1'
  - '§5.2'
  - '§6.3'
constitution_overrides: []
---

# Spec 218: The `tax` sealed view

## Problem

It is 12 December. SRS contributions and CPF cash top-ups only count toward next year's
assessment if they are made by 31 December, so this is when the owner most needs to know how much
relief room is left and what each dollar of it saves. Fynfo already estimates the year's tax on
the salary page (`useSalaryYtdStats`, `calculateTaxSummary`) and stores the owner's reliefs per
year (`tax_relief_entries`), but Atlas cannot see any of it and has to ask.

Depends on spec 215 shipping (views table, route, RPCs, registry, publisher, "Add preset scopes").

## Constitution check

- Satisfies: `§2.1` (sealed per caller in an unlocked session only), `§2.2` (no new route),
  `§2.3` (215's publish action: identity, then vault; reliefs are read by the existing
  `getTaxReliefs`, which uses `requireActionContext`), `§5.1` (no new key material), `§5.2` (no
  new table), `§6.3` (additive migration), `§1.1` (Singapore resident tax only), `§1.2` (an
  estimate from fynfo's own tables; no recommendation is made by fynfo, and the plaintext says
  `estimate: true`).
- Overrides: none.
- Widening: publishes income to date, CPF, reliefs and estimated tax to callers granted
  `view:tax:read`. Owner approval of this spec is approval of that widening (Q1).

## Solution shape

### A. Plaintext (SGD; money `0..MAX_MONEY`; rates are percents `0..100`)

```
{ v: 1, as_of: YYYY-MM-DD, income_year: int, ya: int, estimate: true,
  deadline?:   { date: 'YYYY-12-31', days_left: int },
  profile?:    { resident: bool, nsman: bool, age?: int },
  income_ytd?: { months_recorded, salary, bonus, one_time, cpf_employee },
  ytd?:        Summary,            // income recorded so far
  projected?:  Summary,            // the salary page's annualised estimate
  reliefs?:    { cap_total, cap_room,
                 items: [{ key, label, claimed, cap?, room? }] },
  relief_value?: { per_dollar_pct,
                   srs?:        { room, tax_saved_if_filled },
                   cpf_top_up?: { room, tax_saved_if_filled } } }
Summary = { gross, cpf_employee, reliefs_auto, reliefs_claimed, reliefs_allowed,
            chargeable, tax, effective_rate_pct, marginal_rate_pct }
```

Every key is optional and absent means "unknown", never zero (215's rule).

- **Year**: `income_year` is the year of `as_of`; `ya = income_year + 1` (the comment on
  `TAX_BRACKETS` in `salary/constants.ts` uses the same mapping). `deadline` is 31 December of
  `income_year`, `days_left` counted on the `Asia/Singapore` calendar (new two-line helper; no
  shared SGT date helper exists in `src/lib`).
- **Income and summaries**: `useSalaryYtdStats(records, profileSource)`
  (`salary/hooks/use-salary-ytd-stats.ts`) with `useSalaryRecords()` and `useProfile()`, the
  same hook the salary summary cards use, so the view cannot disagree with the page:
  - `income_ytd` from `monthsRecorded`, `ytdSalary`, `ytdBonus`, `ytdOneTime`;
    `cpf_employee` is `trueSummary.totalCpf` (from `estimateRecordedCpf`).
  - `ytd` ← `trueSummary`, `projected` ← `estSummary` (`TaxSummary` from
    `calculateTaxSummary` in `salary/lib/tax-cpf.ts`): `grossAnnual`, `totalCpf`,
    `earnedIncomeRelief + nsmanRelief` (auto), `additionalReliefs` (claimed),
    `chargeableIncome`, `taxPayable`, `effectiveRate`. `reliefs_allowed` is
    `min(totalCpf + taxReliefs, PERSONAL_RELIEF_CAP)`, the same expression `calculateTaxSummary`
    applies internally.
  - Each summary is absent when the hook returns `null` for it: reliefs still loading or failed,
    or `estimateRecordedCpf` unable to price the year (a year past `CPF_ORDINARY_WAGE_CEILINGS`,
    which today ends at 2026). The whole view waits for `profileState` to settle; an
    `incomplete` profile (no birth year) publishes without `profile.age`, and the summaries then
    carry the default earned-income relief `getEarnedIncomeRelief(null)`, as the page does.
- **Marginal rate** (new): `marginalRatePct(chargeable, year)` =
  `(calculateTax(chargeable + 1, year) − calculateTax(chargeable, year)) × 100`. Defined through
  `calculateTax` so it can never disagree with `TAX_BRACKETS`. For a non-resident it is the
  progressive rate or 15 % (`NON_RESIDENT_RATE`), whichever `calculateTaxSummary` applied.
- **Reliefs**: `useTaxReliefs(income_year)` → `getTaxReliefs` (`salary/actions/relief-actions`).
  `items` lists each saved entry with its `RELIEF_CATALOG` label; `claimed` is the amount the
  owner entered, which is what fynfo knows, not a verified contribution. `cap` and `room` are set
  only where the catalog has a contribution cap: `srs` (`defaultAmount` 15,300) and
  `cpf_top_up` (8,000); `room = max(0, cap − claimed)`, and `cap`/`room` are also published for
  those two when no entry is saved (`claimed: 0`). `cap_total` is `PERSONAL_RELIEF_CAP` (80,000)
  and `cap_room = max(0, cap_total − (totalCpf + taxReliefs))` from `projected`. Non-resident:
  `reliefs` and `relief_value` are omitted, because `calculateTaxSummary` gives non-residents no
  reliefs.
- **Value of relief** (on `projected`, since reliefs offset the whole year's income):
  - `per_dollar_pct` = `projected.marginal_rate_pct`, or `0` when `cap_room` is `0` (the 80,000
    cap already binds, so an extra dollar of relief saves nothing).
  - `tax_saved_if_filled` = `projected.tax` minus the `taxPayable` of `calculateTaxSummary` re-run
    with `additionalReliefs + min(room, cap_room)`, all other inputs identical. This captures
    crossing a bracket, which a flat marginal rate would not. Both are reused calls; only the
    subtraction is new.
- **Size**: at most 7 relief items (`RELIEF_CATALOG`), fixed keys otherwise: under 4 KB.
- Pure builder `src/features/investment-api/lib/view-tax.ts` (new), unit-tested.

### B. Files

- `src/lib/api-v1/views.ts` gains `'tax'`; its strict plaintext schema goes in `src/lib/api-v1/view-schemas.ts` (where 215 put the registry and `planning`).
- `src/features/investment-api/lib/view-tax.ts` (new), including `marginalRatePct` (or in
  `salary/lib/tax-cpf.ts` if the salary page later wants it; this spec does not change the page).
- `src/features/salary/index.ts` / `hooks/index.ts`: export `useSalaryYtdStats`, `calculateTax`,
  `calculateTaxSummary`, `PERSONAL_RELIEF_CAP`, `RELIEF_CATALOG` (no behaviour change). The
  profile barrel imports salary, so the publisher passes `useProfile()` in as `ProfileSource`,
  exactly as `salary-summary-cards.tsx` does, rather than salary importing profile.
- `use-publish-on-unlock.ts`: build `tax` once salary, profile and reliefs settle; the dedup key
  includes `days_left`, so it republishes daily through December.
- `actions/publish-views.ts` accepts `tax?`; `callers-schemas.ts`: `atlas` gains
  `view:tax:read`; `invest-api-rpc.ts`: `SCOPE` gains it.
- Migration `20261212000218_invest_view_tax.sql`: recreate `invest_views_view_check` with every
  view shipped so far plus `'tax'`; add `view:tax:read` to both scope CHECKs,
  `invest_api_create_caller` and `invest_api_add_caller_scopes`. No RPC body change.
- Docs: `docs/api/v1.md` documents the shape, that all figures are fynfo's estimate from
  owner-entered data and not tax advice, the 31 December deadline for SRS and CPF cash top-ups,
  and that the catalog caps are fynfo's constants, not IRAS's live figures.

## Out of scope

- Any change to the tax maths, brackets, CPF model (`employeeCpf` assumes the full-rate, age 55
  and below table), relief catalog or the salary page.
- The previous income year during filing season (January to April); one year per view.
- Foreigner SRS cap (35,700), CPF top-up for family members (a further 8,000), Medisave and
  other reliefs fynfo does not model; employer CPF; rental, dividend or other non-salary income.
- Fynfo filing anything or recommending an amount; Atlas's own advice.

## Acceptance

- [ ] `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test:ci`, `pnpm build` green.
- [ ] Builder tests: `ytd`/`projected` equal `useSalaryYtdStats`' `trueSummary`/`estSummary` for
      the same inputs; summaries absent while reliefs load or fail and for a year past the CPF
      ceiling table; `ya = income_year + 1`; `days_left` is 19 on 2026-12-12 SGT and 0 on
      31 December.
- [ ] `marginalRatePct` table test at bracket edges (19,999 / 20,000 / 20,001 … 1,000,000).
- [ ] Relief value: `per_dollar_pct` is 0 when CPF plus reliefs reach 80,000; filling SRS room
      that crosses a bracket saves the exact `calculateTaxSummary` difference; room never
      negative; non-resident omits `reliefs` and `relief_value`.
- [ ] Schema strictness, `estimate: true` literal required, bounds.
- [ ] Migration and route tests as in 216 for `tax` / `view:tax:read`.
- [ ] Manual: the opened view matches the salary summary cards for the current year.
- [ ] Spec hash matches at impl PR time.

## Risk & reversibility

- **Blast radius**: a stolen Atlas key reveals this year's income, CPF, reliefs and tax estimate
  until revoked. Ballast unaffected.
- **Wrong-number risk**: the estimate inherits every simplification of the salary page; if a
  catalog cap or bracket is out of date, the advice built on it is too. Mitigated by
  `estimate: true`, the docs, and Q3.
- **Reversibility**: code is a git revert; the migration only widens CHECKs and lists.
- **Backout plan**: revert the impl PR; re-register Atlas to withdraw the scope.

## Open questions

Resolved 2026-12-12 by Clarence ("approved 216-218, go with your suggestions"):

- [x] Q1: Publish income to date, CPF, reliefs and the tax estimate to callers granted
      `view:tax:read`? — A: yes.
- [x] Q2: Base `relief_value` on the annualised projection (`estSummary`) rather than income
      recorded so far? — A: the annualised projection.
- [x] Q3: The relief catalog has not been checked against IRAS for YA2027 (for example, Course
      Fees Relief was announced to lapse from YA2026, and the CPF top-up entry covers own top-ups
      only). Fix the catalog under its own spec before this ships, or ship with the caveat? — A: ship with the caveat (the payload carries estimate: true); review the relief catalog against IRAS for YA2027 under its own spec.
- [x] Q4: The relief "claimed" amount is owner-entered; should SRS room instead come from the SRS
      snapshot balance change? — A: no; SRS room comes from the owner-entered relief amount.
- [x] Q5: Approve the migration under AGENTS.md §5? — A: yes.

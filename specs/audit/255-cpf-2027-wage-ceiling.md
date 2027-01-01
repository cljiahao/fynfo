---
id: audit-255
slug: cpf-2027-wage-ceiling
area: audit
status: shipped # owner-authorized audit record (CONSTITUTION §7.4); findings not owner-reviewed
author: Claude
created: 2027-01-01
approved:
shipped: 2027-01-01
impl_pr: https://github.com/cljiahao/fynfo/commit/b6a05692460ba49dc996c4a0d02e693828ae6da0
constitution_satisfies: ['§7.4']
constitution_overrides: []
---

# 2027 CPF ordinary wage ceiling

## Request and scope

On 2027-01-01 Clarence was asked "Add the 2027 CPF ceiling of $8,000 to the Salary page?" and replied "Add it". That is owner-authorized remediation under CONSTITUTION §7.4 and AGENTS §1.5. No migration, new dependency, crypto change or governance edit is in scope.

## Affected paths

- `src/features/salary/constants.ts`
- `test/features/salary/take-home.test.ts`
- `test/features/investment-api/view-tax.test.tsx`

## Evidence

`CPF_ORDINARY_WAGE_CEILINGS` ended at 2026, so from 1 January 2027 the Salary page showed "Tax and CPF estimates unavailable" and the published tax view omitted year-to-date, projected and relief values.

Source: CPF Board contribution rate table from 1 January 2027, "OW: Ordinary Wages (capped at OW ceiling of $8,000)", employee rate 20% at 55 and below: <https://www.cpf.gov.sg/content/dam/web/employer/employer-obligations/documents/jan2027cpfcontributionrates.pdf>. The S$102,000 annual ceiling is unchanged.

## Change

Add the 2027 entry. The two tests that need a year past the table use 2028.

## Acceptance checks

- A 2027 month above S$8,000 has S$1,600 employee CPF.
- A year past the table still publishes no summaries.
- `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test:ci` and `pnpm build` pass.

## Rollback

Revert the commit. No stored data changes shape.

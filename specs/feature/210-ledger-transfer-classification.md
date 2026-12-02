---
id: '210'
slug: ledger-transfer-classification
area: feature
status: shipped # draft | approved | shipped | superseded
author: Claude Code
created: 2026-12-01
approved: 2026-12-01 # owner (Clarence) approved in chat with all recommended answers, including the expense_records.kind migration
shipped: 2026-12-02
impl_pr:
  - https://github.com/cljiahao/fynfo/pull/101
  - https://github.com/cljiahao/fynfo/pull/103
  - https://github.com/cljiahao/fynfo/pull/105
supersedes:
constitution_satisfies:
  - '§2.1'
  - '§2.2'
  - '§2.3'
  - '§2.4'
  - '§2.6'
  - '§5.2'
  - '§5.4'
  - '§6.3'
constitution_overrides: []
---

# Spec 210: Classify refunds, own-account transfers and card repayments so they do not count as spending

Roadmap Phase 5, M1 (`docs/audit/2026-10-24-roadmap.md`), item I of `specs/feature/081-sequential-delivery-roadmap.md`.

## Problem

The ledger can only hold positive spending. `expenseDataSchema` requires `amount: z.number().positive()` (`src/features/expenses/schemas.ts`), and `expense_records` has no notion of kind (`supabase/migrations/20261009000000_atomic_financial_replacements.sql`, `replace_expense_record` accepts `id, date, type, item, info, amount, split_type`). The statement parser already recognises refunds, transfers and card repayments (`src/features/import-review/lib/statement-parser.ts:165-226`, type `StatementClassification` in `src/features/import-review/types.ts`) but the save path accepts only `classification: z.literal('expense')` (`src/features/expenses/lib/import-expense.ts:41`, specs 135 and 136), so those rows are dropped. Consequences:

- A card statement import loses the repayment and refund rows, so the user cannot record them at all.
- If the user instead logs a repayment by hand as an expense, spending is double counted: the purchases already count, and paying the card off counts again.
- A refund cannot offset the purchase it reverses, so category totals, the overview glance, the salary planner `expensesPct` and the published investable amount (spec 207) are overstated.

## Constitution check

- Satisfies: `§2.1` and `§5.4` (the new field is encrypted, so Supabase learns nothing new), `§2.2`/`§2.3` (changes ride the existing expense server actions, `requireUserId()` then `getVaultDekSession()`), `§2.4`/`§2.6` (pages compose features; new helpers exported through the `@/features/expenses` barrel), `§5.2` (no new table; existing RLS on `expense_records` applies), `§6.3` (forward-only migration).
- Overrides: none. No HARD rule is touched, so no governance spec is needed. A migration needs explicit owner approval (`AGENTS.md` §0.3, §5).

## Solution shape

### Data model: a single encrypted `kind` field (smallest design)

Add one nullable encrypted column `expense_records.kind text`. The decrypted value is one of `'expense' | 'refund' | 'transfer' | 'card_repayment'`; `NULL` means `'expense'`, so existing rows need no backfill and rollback is trivial. Amount stays a positive magnitude; **kind decides the sign**, which keeps `expenseDataSchema`'s `positive()` rule and every existing consumer valid.

Options considered:

| Option                                          | Verdict                                                                                                                                                                                                                                 |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Plaintext `kind` column with CHECK              | Smallest SQL, but tells Supabase operators which rows are refunds or transfers. `type` and `split_type` are already plaintext, but a transfer flag is new financial metadata. Rejected for a few extra lines of encryption.             |
| New `ExpenseType` values (`refund`, `transfer`) | Reuses plaintext `type`, but `type` is also a category and drives chart colours, merchant rules and the RPC `NOT IN` list; a refund must keep its original category to net against it. Rejected.                                        |
| Negative amounts                                | Breaks `positive()`, split allocation, anomaly checks (`expense-anomalies.ts:104`), duplicate comparison and the export validators. Rejected.                                                                                           |
| **Encrypted `kind` column (recommended)**       | Zero-knowledge preserved; one new field; null default; works with the existing decrypt path. Aggregation already happens after decryption (`expense-chart.ts`, `glance.ts`, `salary-plan.ts`), so Supabase never needs to filter on it. |

**Migration (owner-approved):** `supabase/migrations/2026MMDD0000NN_expense_kind.sql`: `ALTER TABLE public.expense_records ADD COLUMN IF NOT EXISTS kind text;` and a new version of `replace_expense_record` that accepts an optional `kind` string key (absent or null allowed, else must be a string; the enum cannot be checked on ciphertext, so Zod validates it before encryption). Same `SECURITY INVOKER`, `auth.uid()` ownership and `REVOKE ... FROM PUBLIC, anon, service_role` as today. RLS policies unchanged.

### One place computes a row's effect on spending

Several files each compute a "personal amount" on their own: `src/features/expenses/lib/expense-chart.ts:37`, `src/features/overview/lib/glance.ts:126` (`userAmount`), `src/features/assets/lib/salary-plan.ts:19` (`userExpenseAmount`), plus `owed.ts`, `household-plan.ts:223`, recurring and search. Adding `kind` to each separately would drift. Introduce in `src/features/expenses/lib/utils.ts` (beside `isCountedInExpenseTotals`):

- `ledgerEffect(expense): number`, signed: `expense` returns personal amount (as today, gross minus others' splits); `refund` returns the negative of the amount; `transfer` and `card_repayment` return 0.
- Export it from the barrel and replace the private copies above. The existing `EXPENSE_TOTAL_EXCLUDED_TYPES` (insurance) check still applies on top.
- A refund nets against the category it keeps in `type`, so "Groceries" falls by the refunded amount. Monthly totals may go negative; the stacked chart clamps each category bar at 0 for drawing, while the headline total keeps the true sign.
- Non-expense kinds are restricted to `splitType: 'self'` in v1 (Zod refine plus UI), so household split and owed maths (`owed.ts`, spec 150) never see them.

### Schema and actions

- `src/features/expenses/types.ts`: `ExpenseKind` union; `ExpenseData.kind?: ExpenseKind` (absent means expense).
- `src/features/expenses/schemas.ts`: `kind: z.enum([...]).optional()`; refine that non-expense kinds require `splitType === 'self'`.
- `src/features/expenses/actions/expense-actions.ts`: `getExpenses` selects and decrypts `kind` (select list at line 104 and the shared-reads at ~133); `upsertExpense` encrypts it with `encryptPayload` when present (line 238 block) and passes it in `p_record`. Existing callers compile unchanged.
- Backup/restore (spec 209): bump `EXPORT_VERSION`, add optional `kind` to the expense export schema; old files restore with `kind` absent.

### Statement import: detection and review

- Detection already exists in `statement-parser.ts:165-226` (`/\bREFUND\b/`, `/\bTRANSFER\b/`, `/CARD (?:PAYMENT|REPAYMENT)|PAYMENT THANK YOU|PAYMT THRU/`, sign markers CR, parentheses, minus). Keep it as the **suggestion** (`suggestedClassification`); nothing is auto-applied without the existing review step.
- Widen the save contract in `import-expense.ts:41` from `z.literal('expense')` to the four saveable kinds. Rules for saving: `refund` needs a source credit; `card_repayment` and `transfer` accept either direction (excluded from spending anyway); `other_credit`, `unknown` and `summary` rows stay blocked, and the user can reclassify them to one of the four kinds after reading the source. Amount is saved as the absolute value; the sign evidence goes into the row note as today.
- `statement-row-card.tsx` and `statement-review.tsx` already render a classification control; extend the option list and the eligibility check in `import-selection.ts`, and show a "does not count as spending" badge for non-expense kinds.
- **Pair suggestion (small, optional within v1):** inside one import batch, flag a debit and a credit with equal amount within 3 days as a probable own-account transfer pair, shown as a hint on both rows. No cross-statement or cross-session matching in v1; that needs persisted state and is deferred.
- **Duplicate warnings** (`import-expense.ts` / `DuplicateMatch`): compare only within the same kind. Otherwise a refund of 42.00 would warn against the 42.00 purchase it reverses.
- Merchant rules (`src/features/merchant-rules`) are unchanged: they set category and description, not kind.

### UI to reclassify

- Expense table (`editable-expense-row.tsx`, `expense-table.tsx`): a Kind select (Expense, Refund, Transfer, Card repayment) in the row editor, a small badge on non-expense rows, and a toolbar filter "Show transfers and repayments" defaulting to shown but visually muted. Changing kind goes through `upsertExpense`.
- Quick-add (`expense-quick-add.tsx`): no new control in v1; manual entry creates expenses. Users reclassify afterwards, which covers hand-entered repayments.
- Copy states the effect plainly: "Refund: subtracts from {category}", "Transfer and card repayment: not counted as spending".

### Consumers to audit (tests assert each)

Chart and averages, overview glance, salary planner `expensesPct` and investable budgets (`use-investable-budgets.ts`), published investable amount (`src/features/investment-api`, spec 207), anomaly review (`expense-anomalies.ts`; skip non-expense kinds), record search, recurring templates (kind not copied), reuse draft (`reuse-draft.ts`; a reused row is an expense), CSV/JSON export.

## Out of scope

- Cross-statement transfer matching and persisted pairing; linking a refund to its original purchase by id.
- Foreign-currency refunds (currency inference remains blocked per specs 135 and 136).
- Treating dividends or salary credits as ledger kinds; `other_credit` stays unsaveable.
- Kind-aware merchant rules, bulk reclassify, and a reconciliation report.
- Splitting or sharing refunds and transfers with a household.
- Retroactive detection on existing saved expenses.

## Acceptance

- [ ] `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test:ci`, `pnpm build` green
- [ ] Migration reviewed and approved by owner; applies cleanly on the 147 local stack; existing rows read as `expense`.
- [ ] `ledgerEffect` unit tests: expense, shared expense (personal share only), refund (negative), transfer and card repayment (zero), insurance exclusion still applies.
- [ ] Regression: chart, glance, salary-plan, investable budgets and overview totals unchanged for a ledger with no `kind` values (snapshot of existing fixtures).
- [ ] Tests: a refund reduces its category and month total; a card repayment and a transfer change no totals; the stacked chart clamps display at 0 but the headline keeps sign.
- [ ] Schema tests: non-expense kind with `splitType: 'shared'` rejected; unknown kind rejected; absent kind valid.
- [ ] Action tests: `kind` encrypted at rest (stored value is not the plaintext word), round-trips through `getExpenses`, `requireUserId()` then `getVaultDekSession()` order intact.
- [ ] Import tests: parser suggestion still produced for refund, transfer and repayment text; those rows can now be saved after review; `other_credit` and `unknown` stay blocked; duplicate comparison ignores rows of a different kind; in-batch pair hint appears for equal opposite amounts within 3 days.
- [ ] Export/restore round trip keeps `kind`; an old export without `kind` still validates.
- [ ] Manual: import a statement containing a refund and a card payment, reclassify one in the table, confirm the overview total moves as described.
- [ ] Spec hash matches at impl PR time

## Risk & reversibility

- **Blast radius:** every spending total in the app reads through `ledgerEffect`, so a mistake shifts the numbers users trust. The no-`kind` regression snapshot is the guard.
- **Reversibility:** the column is nullable and additive. Reverting code leaves `kind` ciphertext ignored; rows saved as refunds would then show as positive spending until redeployed, so back out by re-forwarding rather than dropping data. The migration is forward-only (§6.3).
- **Backout plan:** revert the PR; leave the column. If wrongly classified rows were saved, a follow-up action can null `kind` for the affected ids.

## Open questions for owner

- [x] Q1: Encrypted `kind` column or plaintext column with CHECK? — Owner: Clarence — Recommended: encrypted (zero-knowledge; costs a few lines). — Answer: as recommended (Clarence, 2026-12-01)
- [x] Q2: Should refunds net against their category and month, or only be tagged and excluded like transfers? — Owner: Clarence — Recommended: net (a refund of groceries lowers groceries); excluding it would leave the original purchase overstated. — Answer: as recommended (Clarence, 2026-12-01)
- [x] Q3: Allow monthly and category totals to go negative? — Owner: Clarence — Recommended: yes for the numbers, clamp only the chart bars. — Answer: as recommended (Clarence, 2026-12-01)
- [x] Q4: Include the in-batch transfer pair hint in v1? — Owner: Clarence — Recommended: yes, it is a few lines on top of the existing duplicate comparison; defer persisted cross-statement pairing. — Answer: as recommended (Clarence, 2026-12-01)
- [x] Q5: Restrict non-expense kinds to self-only (no household split) in v1? — Owner: Clarence — Recommended: yes; household shared refunds need a settled-split design of their own. — Answer: as recommended (Clarence, 2026-12-01)
- [x] Q6: Add a kind control to quick-add or leave reclassification to the table and import review? — Owner: Clarence — Recommended: leave it out of quick-add for v1. — Answer: as recommended (Clarence, 2026-12-01)
- [x] Q7: Sequencing with spec 209? — Owner: Clarence — Recommended: independent, but if 209 Part A ships first, this spec only adds the optional `kind` to the backup schema; if 210 ships first, 209 includes it from the start. — Answer: as recommended (Clarence, 2026-12-01)

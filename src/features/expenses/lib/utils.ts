import { EXPENSE_TOTAL_EXCLUDED_TYPES } from '../constants';
import type { ExpenseData, ExpenseSplitData, ExpenseType } from '../types';

/** Whether an expense type counts toward "total expenses" aggregates. */
export function isCountedInExpenseTotals(type: ExpenseType): boolean {
  return !EXPENSE_TOTAL_EXCLUDED_TYPES.includes(type);
}

/**
 * Signed effect of a record on personal spending: an expense is the user's
 * own share (gross minus others' splits), a refund subtracts, and transfers
 * and card repayments do not count. Every spending total reads through this
 * so a new kind cannot be summed as an expense by one consumer.
 */
export function ledgerEffect(
  expense: Pick<ExpenseData, 'amount' | 'splitType' | 'splits' | 'kind'>
): number {
  switch (expense.kind) {
    case 'refund':
      return -expense.amount;
    case 'transfer':
    case 'card_repayment':
      return 0;
    default:
      if (expense.splitType === 'shared' && expense.splits.length > 0) {
        return (
          expense.amount - expense.splits.reduce((sum, s) => sum + s.amount, 0)
        );
      }
      return expense.amount;
  }
}

/** Transfers and card repayments are not spending, so they must not even shape month spans or "last expense" dates. */
export function isSpendingRecord(expense: Pick<ExpenseData, 'kind'>): boolean {
  return expense.kind !== 'transfer' && expense.kind !== 'card_repayment';
}

export function generateId(): string {
  return `exp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Build a fresh "self" (non-split) expense payload with a generated id. Single
 * source of truth for the quick-add / paste submit paths so the shape stays in
 * lock-step.
 */
export function buildSelfExpense(p: {
  date: string;
  type: ExpenseType;
  item: string;
  info: string;
  amount: number;
}): ExpenseData {
  return { id: generateId(), ...p, splitType: 'self', splits: [] };
}

/**
 * Decides what happens when the split modal is confirmed for a row.
 * Returns the next row state and whether it should persist immediately.
 *
 * Existing, valid rows (`!isNew` with a date and a positive amount) persist on
 * confirm so split edits made in the modal are not lost — the modal close does
 * not trigger the row blur-save. New (unsaved) rows only stage the splits
 * locally and still save via the Enter/blur path once date + amount are valid.
 */
export function resolveSplitConfirm(
  data: ExpenseData,
  isNew: boolean,
  splits: ExpenseSplitData[]
): { next: ExpenseData; shouldSave: boolean } {
  const next: ExpenseData = { ...data, splits, id: data.id || generateId() };
  const shouldSave = !isNew && Boolean(next.date) && next.amount > 0;
  return { next, shouldSave };
}

/**
 * Optimistic cache transform for settling splits. Returns a new list with
 * `settled` flipped on every split whose `person` matches, for expenses whose
 * id is in `expenseIds`. Pure — inputs are not mutated. A single id covers the
 * per-row `settleSplit` case; many ids cover the month case.
 */
export function applySplitSettlement(
  list: ExpenseData[],
  expenseIds: readonly string[],
  person: string,
  settled: boolean
): ExpenseData[] {
  const ids = new Set(expenseIds);
  return list.map((expense) => {
    if (!ids.has(expense.id)) return expense;
    return {
      ...expense,
      splits: expense.splits.map((s) =>
        s.person === person ? { ...s, settled } : s
      ),
    };
  });
}

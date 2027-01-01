import type { ExpenseData } from '@/features/expenses';
import { EXPENSE_TREND_WINDOW_MONTHS } from '../constants';
import { calcRecentAvgExpense } from './salary-plan';

export type ExpensesBasis = 'avg12' | 'avg3' | 'own';

/** What the user picked: an average to follow, or their own monthly figure. */
export type ExpensesChoice = 'avg12' | 'avg3' | number;

export interface PlannerExpenses {
  /** The monthly expenses the plan runs on. */
  amount: number;
  /** What `amount` is; differs from the choice when the 3-month average cannot be trusted. */
  basis: ExpensesBasis;
  avg12: number;
  avg3: number;
  /** How many of the last 3 full months have spending. */
  monthsWithSpend: number;
}

/**
 * The one reading of the expenses choice, so the screen and every figure
 * published from it agree.
 */
export function resolvePlannerExpenses(
  choice: ExpensesChoice,
  expenseRows: ExpenseData[] | undefined,
  now: Date
): PlannerExpenses {
  const long = calcRecentAvgExpense(expenseRows, now, 12);
  const short = calcRecentAvgExpense(
    expenseRows,
    now,
    EXPENSE_TREND_WINDOW_MONTHS
  );
  const averages = {
    avg12: long.average,
    avg3: short.average,
    monthsWithSpend: short.monthsWithSpend,
  };
  if (typeof choice === 'number') {
    return { ...averages, amount: choice, basis: 'own' };
  }
  // An empty recent month usually means expenses not yet imported, which would
  // pull the average down and raise what the plan says can be invested.
  if (
    choice === 'avg3' &&
    short.monthsWithSpend === EXPENSE_TREND_WINDOW_MONTHS
  ) {
    return { ...averages, amount: Math.round(short.average), basis: 'avg3' };
  }
  return { ...averages, amount: Math.round(long.average), basis: 'avg12' };
}

/**
 * The figure that replaces the 12-month average, or null to follow it. Null
 * rather than the rounded average, so derivations keep the unrounded one.
 */
export function plannerExpensesOverride({
  amount,
  basis,
}: PlannerExpenses): number | null {
  return basis === 'avg12' ? null : amount;
}

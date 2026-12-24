import type { ExpenseData } from '@/features/expenses';
import type { StatementPeriod } from '../types';
import { CAPTURE_FLAG_WINDOW_DAYS, shiftDate } from './saved-matches';

export interface ReadRange {
  from: string;
  to: string;
}

/** The dates duplicate matching looks at: the rows and the statement period,
 * padded by the widest match window. */
export function duplicateWindow(
  dates: readonly string[],
  period: StatementPeriod
): ReadRange {
  const sorted = [...dates, period.from, period.to].filter(Boolean).sort();
  return {
    from: shiftDate(sorted[0], -CAPTURE_FLAG_WINDOW_DAYS),
    to: shiftDate(sorted[sorted.length - 1], CAPTURE_FLAG_WINDOW_DAYS),
  };
}

/** Widens the duplicate window back a year, so one read also serves category
 * history. */
export function historyRange(window: ReadRange, statementEnd: string) {
  // The read rejects a date that does not exist, such as a shifted leap day.
  const yearBefore =
    `${Number(statementEnd.slice(0, 4)) - 1}${statementEnd.slice(4)}`.replace(
      /-02-29$/,
      '-02-28'
    );
  return {
    from: yearBefore < window.from ? yearBefore : window.from,
    to: window.to,
  };
}

/** Matching must not see the older history rows. */
export function withinRange(
  expenses: readonly ExpenseData[],
  { from, to }: ReadRange
): ExpenseData[] {
  return expenses.filter((expense) => {
    const day = expense.date.slice(0, 10);
    return day >= from && day <= to;
  });
}

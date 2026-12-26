import {
  isCountedInExpenseTotals,
  isSpendingRecord,
  ledgerEffect,
  type ExpenseData,
} from '@/features/expenses';
import { buildMonthlyReview } from '@/features/review';
import { monthlyTakeHome, type SalaryData } from '@/features/salary';

const WINDOW_MONTHS = 12;

/** Money is in integer cents; null means the month has nothing recorded for that figure. */
export interface TakeHomeMonth {
  month: string;
  takeHome: number | null;
  /** Salary is recorded, but its CPF has no estimate, so take-home is unknown. */
  cpfUnknown: boolean;
  /** Without insurance premiums. */
  spending: number | null;
  insurance: number;
  /** Null unless both take-home and spending are recorded. */
  saved: number | null;
}

// The current month is left out: a part month would read as money saved.
function monthsBefore(currentMonth: string): string[] {
  const [year, month] = currentMonth.split('-').map(Number);
  return Array.from({ length: WINDOW_MONTHS }, (_, i) => {
    const index = year * 12 + month - 1 - WINDOW_MONTHS + i;
    return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
  });
}

function takeHomeFor(salary: SalaryData[], month: string) {
  // A bonus or one-time payment alone is not a recorded salary.
  const recorded = salary.some(
    (record) =>
      record.id === month && record.lines.some((line) => line.type === 'salary')
  );
  const takeHome = recorded ? monthlyTakeHome(salary, month) : null;
  return {
    takeHome: takeHome === null ? null : Math.round(takeHome * 100),
    cpfUnknown: recorded && takeHome === null,
  };
}

export function buildTakeHomeSeries(
  salary: SalaryData[],
  expenses: ExpenseData[],
  currentMonth: string
): TakeHomeMonth[] {
  const counted = expenses.filter((expense) =>
    isCountedInExpenseTotals(expense.type)
  );
  return monthsBefore(currentMonth).map((month) => {
    const inMonth = (expense: ExpenseData) =>
      expense.date.slice(0, 7) === month && isSpendingRecord(expense);
    const personal = counted.some(inMonth)
      ? buildMonthlyReview(month, [], [], counted).personalSpending
      : null;
    const spending = personal === null ? null : Math.round(personal * 100);
    const insurance = expenses
      .filter(
        (expense) => inMonth(expense) && !isCountedInExpenseTotals(expense.type)
      )
      .reduce(
        (sum, expense) => sum + Math.round(ledgerEffect(expense) * 100),
        0
      );
    const { takeHome, cpfUnknown } = takeHomeFor(salary, month);
    return {
      month,
      takeHome,
      cpfUnknown,
      spending,
      insurance,
      saved:
        takeHome === null || spending === null
          ? null
          : takeHome - spending - insurance,
    };
  });
}

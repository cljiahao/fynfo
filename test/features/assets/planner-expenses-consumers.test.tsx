// @vitest-environment jsdom
import HouseholdSurplusReporter from '@/app/dashboard/household/household-surplus-reporter';
import { useInvestableBudgets, usePlannerValues } from '@/features/assets';
import { derivePersonalSurplus } from '@/features/assets/lib/personal-surplus';
import {
  computePlannerFigures,
  plannerFormSettings,
} from '@/features/assets/lib/planner-figures';
import { cleanup, render, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { salaryRow } from '../../helpers/salary-fixture';

const NOW = new Date(2026, 10, 15);
const SETTINGS = {
  emergencyMonths: 6,
  warChestMonths: 3,
  titheEnabled: false,
  tithePct: 10,
  allowanceEnabled: false,
  allowancePct: 5,
  expenseBufferPct: 0,
};
const SNAPSHOT = {
  id: '2026-10',
  entries: [{ category: 'savings' as const, account: 'a', amount: 60000 }],
};
const SALARY = [salaryRow('2026-01', 8000, 0)];
const spend = (date: string, amount: number) => ({
  id: date,
  date,
  type: 'food_drink' as const,
  item: 'x',
  info: '',
  amount,
  splitType: 'self' as const,
  splits: [],
});
// 12-month average 2,000; 3-month average 1,000.
const ROWS = [
  spend('2026-05-10', 3000),
  spend('2026-06-10', 3000),
  spend('2026-07-10', 3000),
  spend('2026-08-10', 1000),
  spend('2026-09-10', 1000),
  spend('2026-10-10', 1000),
];

let rows = ROWS;
const invested = vi.fn();

const loaded = <T,>(data: T) => ({ data, isSuccess: true, isError: false });
vi.mock('@/features/salary', async (original) => ({
  ...(await original<object>()),
  useSalaryRecords: () => loaded(SALARY),
}));
vi.mock('@/features/expenses', async (original) => ({
  ...(await original<object>()),
  useExpenses: () => loaded(rows),
}));
vi.mock('@/features/household', async (original) => ({
  ...(await original<object>()),
  useHouseholdPlan: () => loaded({ state: 'none' }),
}));
vi.mock('@/features/assets/hooks/use-planner-settings', () => ({
  usePlannerSettings: () => loaded(SETTINGS),
  useUpsertPlannerSettings: () => ({}),
}));
vi.mock('@/features/assets/hooks/use-snapshots', () => ({
  useSnapshots: () => loaded([SNAPSHOT]),
}));
vi.mock('@/features/assets/hooks/use-investment-budgets', async (original) => ({
  ...(await original<object>()),
  useInvestmentBudgets: (input: { investmentAmount: number }) => {
    invested(input.investmentAmount);
    return { breakdown: { budgets: null }, estimatesReady: true };
  },
}));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  rows = ROWS;
  invested.mockClear();
  window.localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function consumers() {
  const values = renderHook(() => usePlannerValues(SNAPSHOT, true)).result
    .current;
  renderHook(() => useInvestableBudgets());
  const onSurplus = vi.fn();
  render(<HouseholdSurplusReporter onSurplus={onSurplus} />);
  return {
    values,
    investable: invested.mock.calls.at(-1)?.[0],
    surplus: onSurplus.mock.calls.at(-1)?.[0],
  };
}

function expected(expenses: number) {
  return {
    investment: computePlannerFigures({
      salary: 8000,
      expenses,
      settings: plannerFormSettings(SETTINGS),
      snapshot: SNAPSHOT,
      household: null,
      now: NOW,
    }).plan.investmentAmt,
    surplus: derivePersonalSurplus({
      snapshots: [SNAPSHOT],
      settings: SETTINGS,
      averageExpense: expenses,
      override: null,
    }),
  };
}

describe('planned monthly expenses across consumers', () => {
  it.each([
    ['nothing stored', null, ROWS, 2000, 'avg12', -50],
    ['a stored figure', '1500', ROWS, 1500, 'own', 100 / 3],
    // The drift runs against the figure in use, not against the 12 months.
    ['the 3-month average', 'avg3', ROWS, 1000, 'avg3', 100],
    // 11,000 over six months once October is missing.
    [
      'a 3-month average with an empty month',
      'avg3',
      ROWS.slice(0, -1),
      11000 / 6,
      'avg12',
      // Two months of 1,000 and an empty one against the 11,000 over six.
      (2000 / 3 / (11000 / 6) - 1) * 100,
    ],
  ])('agree for %s', (_label, stored, history, figure, basis, drift) => {
    if (stored !== null)
      window.localStorage.setItem('fynfo:planner-expenses-override', stored);
    rows = history;
    const { values, investable, surplus } = consumers();
    const rounded = expected(Math.round(figure));

    expect(values).toMatchObject({
      expenses: Math.round(figure),
      expenseBasis: basis,
      investmentAmount: rounded.investment,
    });
    expect(values?.expenseDriftPct).toBeCloseTo(drift);
    expect(investable).toBe(rounded.investment);
    // The surplus follows the unrounded average, so it is not rounded here.
    expect(surplus).toBe(expected(figure).surplus);
  });
});

import {
  plannerExpensesOverride,
  resolvePlannerExpenses,
} from '@/features/assets/lib/planner-expenses';
import type { ExpenseData } from '@/features/expenses';
import { describe, expect, it } from 'vitest';

const NOW = new Date(2026, 10, 15);

const spend = (date: string, amount: number): ExpenseData => ({
  id: `${date}-${amount}`,
  date,
  type: 'food_drink',
  item: 'x',
  info: '',
  amount,
  splitType: 'self',
  splits: [],
});

// A year at 3,000 a month, then the three months before NOW at 2,000.
const ROWS = [
  ...['11', '12'].map((m) => spend(`2025-${m}-10`, 3000)),
  ...['01', '02', '03', '04', '05', '06', '07'].map((m) =>
    spend(`2026-${m}-10`, 3000)
  ),
  ...['08', '09', '10'].map((m) => spend(`2026-${m}-10`, 2000)),
];
const LAST_MONTH_MISSING = ROWS.filter((r) => !r.date.startsWith('2026-10'));

describe('resolvePlannerExpenses', () => {
  it('follows the rounded 12-month average by default', () => {
    const resolved = resolvePlannerExpenses('avg12', ROWS, NOW);
    expect(resolved).toEqual({
      amount: 2750,
      basis: 'avg12',
      avg12: 2750,
      avg3: 2000,
      monthsWithSpend: 3,
    });
    expect(plannerExpensesOverride(resolved)).toBeNull();
  });

  it('uses the 3-month average when every recent month has spending', () => {
    const resolved = resolvePlannerExpenses('avg3', ROWS, NOW);
    expect(resolved).toMatchObject({ amount: 2000, basis: 'avg3' });
    expect(plannerExpensesOverride(resolved)).toBe(2000);
  });

  it('falls back to 12 months when a recent month is empty', () => {
    const resolved = resolvePlannerExpenses('avg3', LAST_MONTH_MISSING, NOW);
    expect(resolved).toMatchObject({ basis: 'avg12', monthsWithSpend: 2 });
    expect(resolved.amount).toBe(Math.round(resolved.avg12));
    expect(plannerExpensesOverride(resolved)).toBeNull();
  });

  it('keeps an own figure unrounded', () => {
    const resolved = resolvePlannerExpenses(1234.5, ROWS, NOW);
    expect(resolved).toMatchObject({ amount: 1234.5, basis: 'own' });
    expect(plannerExpensesOverride(resolved)).toBe(1234.5);
  });

  it.each([[[]], [undefined]])('handles expenses of %j', (rows) => {
    expect(resolvePlannerExpenses('avg3', rows, NOW)).toEqual({
      amount: 0,
      basis: 'avg12',
      avg12: 0,
      avg3: 0,
      monthsWithSpend: 0,
    });
    expect(resolvePlannerExpenses(500, rows, NOW)).toMatchObject({
      amount: 500,
      basis: 'own',
    });
  });

  it('counts a month only once it is complete', () => {
    const lastDay = new Date(2026, 9, 31, 23, 59);
    const firstDay = new Date(2026, 10, 1);
    expect(resolvePlannerExpenses('avg3', ROWS, lastDay).avg3).toBeCloseTo(
      (3000 + 2000 + 2000) / 3
    );
    expect(resolvePlannerExpenses('avg3', ROWS, firstDay).avg3).toBe(2000);
    // On the first of a month nothing is imported for the month just ended yet.
    expect(
      resolvePlannerExpenses('avg3', LAST_MONTH_MISSING, firstDay).basis
    ).toBe('avg12');
  });
});

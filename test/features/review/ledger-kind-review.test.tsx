// @vitest-environment jsdom
import type { ExpenseData } from '@/features/expenses';
import { LatestRecords } from '@/features/overview/components/latest-records';
import {
  compareBudget,
  qualifyBudgetSpending,
} from '@/features/review/lib/budget-reserve';
import { buildMonthlyReview } from '@/features/review/lib/monthly-review';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

function row(over: Partial<ExpenseData> = {}): ExpenseData {
  return {
    id: 'e1',
    date: '2026-10-05',
    type: 'groceries',
    item: 'Shop',
    info: '',
    amount: 100,
    splitType: 'self',
    splits: [],
    ...over,
  };
}

const mixed = [
  row({ id: 'a', amount: 100 }),
  row({ id: 'r', amount: 30, kind: 'refund' }),
  row({ id: 't', amount: 500, kind: 'transfer' }),
  row({ id: 'c', amount: 200, kind: 'card_repayment' }),
];

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('monthly review with kinds', () => {
  it('nets a refund and ignores transfers and card repayments', () => {
    const review = buildMonthlyReview('2026-10', [], [], mixed);
    expect(review.personalSpending).toBe(70);
    expect(review.expenseCount).toBe(4);
  });

  it('keeps flagging a plain expense whose splits exceed the amount', () => {
    const review = buildMonthlyReview(
      '2026-10',
      [],
      [],
      [
        row({
          splitType: 'shared',
          splits: [{ person: 'A', amount: 150, settled: false }],
        }),
      ]
    );
    expect(review.personalSpending).toBeNull();
  });
});

describe('budget reserve with kinds', () => {
  it('records a month containing a refund and a transfer', () => {
    const review = buildMonthlyReview('2026-10', [], [], mixed);
    expect(qualifyBudgetSpending('2026-10', mixed, review)).toEqual({
      status: 'recorded',
      cents: 7000,
      expenseCount: 4,
    });
  });

  it('allows a net-negative month and compares it against a limit', () => {
    const refunds = [row({ amount: 40, kind: 'refund' })];
    const review = buildMonthlyReview('2026-10', [], [], refunds);
    const spending = qualifyBudgetSpending('2026-10', refunds, review);
    expect(spending).toEqual({
      status: 'recorded',
      cents: -4000,
      expenseCount: 1,
    });
    expect(compareBudget(10000, spending)).toEqual({
      status: 'within-limit',
      remainingCents: 14000,
    });
  });
});

describe('latest records with kinds', () => {
  it('totals this month through the signed ledger effect', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-15T00:00:00Z'));
    render(
      <LatestRecords
        snapshots={[]}
        salary={[]}
        expenses={mixed}
        assetsState="ready"
        salaryState="ready"
        expensesState="ready"
        retryAssets={() => {}}
        retrySalary={() => {}}
        retryExpenses={() => {}}
      />
    );
    expect(screen.getAllByText('$70').length).toBeGreaterThan(0);
  });
});

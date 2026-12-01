import { calcRecentAvgExpense } from '@/features/assets/lib/salary-plan';
import { ledgerEffect } from '@/features/expenses';
import { buildExpenseAnomalyReview } from '@/features/expenses/lib/expense-anomalies';
import { buildExpenseChart } from '@/features/expenses/lib/expense-chart';
import { createReuseDraft } from '@/features/expenses/lib/reuse-draft';
import { expenseDataSchema } from '@/features/expenses/schemas';
import type { ExpenseData, ExpenseKind } from '@/features/expenses/types';
import { spendingGlance } from '@/features/overview/lib/glance';
import { describe, expect, it } from 'vitest';

function row(over: Partial<ExpenseData> = {}): ExpenseData {
  return {
    id: 'e1',
    date: '2026-09-10',
    type: 'groceries',
    item: 'Shop',
    info: '',
    amount: 100,
    splitType: 'self',
    splits: [],
    ...over,
  };
}

const NOW = new Date('2026-10-15T04:00:00Z');

describe('ledgerEffect', () => {
  it('returns the amount for an expense with or without kind', () => {
    expect(ledgerEffect(row())).toBe(100);
    expect(ledgerEffect(row({ kind: 'expense' }))).toBe(100);
  });

  it('returns only the personal share of a shared expense', () => {
    expect(
      ledgerEffect(
        row({
          splitType: 'shared',
          splits: [{ person: 'A', amount: 30, settled: false }],
        })
      )
    ).toBe(70);
  });

  it('is negative for a refund and zero for transfers and repayments', () => {
    expect(ledgerEffect(row({ kind: 'refund' }))).toBe(-100);
    expect(ledgerEffect(row({ kind: 'transfer' }))).toBe(0);
    expect(ledgerEffect(row({ kind: 'card_repayment' }))).toBe(0);
  });
});

describe('totals with kinds', () => {
  const history: ExpenseData[] = [
    row({ id: 'a', amount: 100 }),
    row({ id: 'b', amount: 40, kind: 'refund' }),
    row({ id: 'c', amount: 500, kind: 'transfer', type: 'other' }),
    row({ id: 'd', amount: 700, kind: 'card_repayment', type: 'other' }),
  ];

  it('chart nets a refund against its category and ignores transfers and repayments', () => {
    const chart = buildExpenseChart(history, NOW)!;
    const sep = chart.chartData.find((p) => p.monthKey === '2026-09')!;
    expect(sep.groceries).toBe(60);
    expect(sep.other).toBe(0);
    expect(sep.total).toBe(60);
    expect(chart.totalExpense).toBe(60);
  });

  it('chart clamps a negative category bar at 0 but keeps the signed total', () => {
    const chart = buildExpenseChart(
      [row({ amount: 25, kind: 'refund' }), row({ id: 'x', type: 'bills' })],
      NOW
    )!;
    const sep = chart.chartData.find((p) => p.monthKey === '2026-09')!;
    expect(sep.groceries).toBe(0);
    expect(sep.total).toBe(75);
    const only = buildExpenseChart([row({ amount: 25, kind: 'refund' })], NOW)!;
    expect(only.totalExpense).toBe(-25);
  });

  it('glance month total and categories net refunds and skip non-spending kinds', () => {
    const glance = spendingGlance(history, '2026-09');
    expect(glance.total).toBe(60);
    expect(glance.categories).toEqual([{ key: 'groceries', amount: 60 }]);
  });

  it('planner average nets refunds and ignores transfers and repayments', () => {
    const result = calcRecentAvgExpense(history, NOW, 12);
    expect(result.average).toBe(60);
    expect(result.monthsUsed).toBe(1);
  });

  it('transfers and repayments do not widen the averaging span', () => {
    const early = row({
      id: 'old',
      date: '2026-01-05',
      kind: 'transfer',
      amount: 900,
    });
    expect(calcRecentAvgExpense([early, ...history], NOW, 12)).toEqual(
      calcRecentAvgExpense(history, NOW, 12)
    );
  });

  it('insurance is still excluded from planner totals', () => {
    const insurance = row({ id: 'i', type: 'insurance', amount: 999 });
    expect(calcRecentAvgExpense([insurance], NOW, 12).average).toBe(0);
  });
});

describe('ledger with no kind values is unchanged', () => {
  const ledger: ExpenseData[] = [
    row({ id: '1', date: '2026-07-03', amount: 12.34, type: 'food_drink' }),
    row({
      id: '2',
      date: '2026-08-04',
      amount: 90.1,
      type: 'bills',
      splitType: 'shared',
      splits: [{ person: 'P', amount: 30.05, settled: true }],
    }),
    row({ id: '3', date: '2026-09-05', amount: 55.55 }),
    row({ id: '4', date: '2026-09-20', amount: 8, type: 'transport' }),
    row({ id: '5', date: '2026-09-21', amount: 250, type: 'insurance' }),
  ];

  it('chart, glance and planner average match the pre-kind figures', () => {
    const chart = buildExpenseChart(ledger, NOW)!;
    expect(chart.totalExpense).toBe(12.34 + 60.05 + 55.55 + 8 + 250);
    expect(chart.chartData.find((p) => p.monthKey === '2026-08')!.bills).toBe(
      60.05
    );
    const glance = spendingGlance(ledger, '2026-09');
    expect(glance.total).toBe(63.55);
    expect(glance.average).toBe(36.2);
    const avg = calcRecentAvgExpense(ledger, NOW, 12);
    expect(avg.monthsUsed).toBe(3);
    expect(avg.average).toBeCloseTo((12.34 + 60.05 + 63.55) / 3, 10);
  });
});

describe('anomaly review', () => {
  it('skips non-expense kinds', () => {
    const base = ['2026-06', '2026-07', '2026-08'].map((m) =>
      row({ id: `b-${m}`, date: `${m}-15`, amount: 50 })
    );
    const selected = row({ id: 's', date: '2026-09-15', amount: 100 });
    const noisy = row({
      id: 'n',
      date: '2026-09-16',
      amount: 5000,
      kind: 'transfer',
    });
    const clean = buildExpenseAnomalyReview(
      [...base, selected],
      '2026-09',
      '2026-10'
    );
    const withTransfer = buildExpenseAnomalyReview(
      [...base, selected, noisy],
      '2026-09',
      '2026-10'
    );
    expect(withTransfer).toEqual(clean);
    const withRefund = buildExpenseAnomalyReview(
      [...base, selected, { ...noisy, id: 'rf', kind: 'refund' }],
      '2026-09',
      '2026-10'
    );
    expect(withRefund).toEqual(clean);
  });
});

describe('reuse draft', () => {
  it('turns a reused refund into a plain expense', () => {
    const draft = createReuseDraft(row({ kind: 'refund' }), '2026-10-01');
    expect(draft.kind).toBeUndefined();
  });
});

describe('expenseDataSchema kind', () => {
  it('accepts an absent kind and each known kind on a self expense', () => {
    expect(expenseDataSchema.safeParse(row()).success).toBe(true);
    for (const kind of [
      'expense',
      'refund',
      'transfer',
      'card_repayment',
    ] satisfies ExpenseKind[])
      expect(expenseDataSchema.safeParse(row({ kind })).success).toBe(true);
  });

  it('rejects an unknown kind', () => {
    expect(
      expenseDataSchema.safeParse({ ...row(), kind: 'gift' }).success
    ).toBe(false);
  });

  it('rejects non-expense kinds on shared splits but allows shared expenses', () => {
    const shared = {
      splitType: 'shared' as const,
      splits: [{ person: 'A', amount: 10, settled: false }],
    };
    expect(
      expenseDataSchema.safeParse(row({ ...shared, kind: 'refund' })).success
    ).toBe(false);
    expect(
      expenseDataSchema.safeParse(row({ ...shared, kind: 'expense' })).success
    ).toBe(true);
  });
});

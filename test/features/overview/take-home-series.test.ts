import type { ExpenseData } from '@/features/expenses';
import { buildTakeHomeSeries } from '@/features/overview/lib/take-home-series';
import { describe, expect, it } from 'vitest';
import { salaryRow } from '../../helpers/salary-fixture';

let nextId = 0;
function expense(
  date: string,
  amount: number,
  extra: Partial<ExpenseData> = {}
): ExpenseData {
  return {
    id: `e${(nextId += 1)}`,
    date,
    amount,
    item: 'Item',
    info: '',
    type: 'other',
    splitType: 'self',
    splits: [],
    ...extra,
  };
}

const month = (series: ReturnType<typeof buildTakeHomeSeries>, id: string) =>
  series.find((row) => row.month === id)!;

describe('buildTakeHomeSeries', () => {
  it('covers the 12 months before the current one, oldest first', () => {
    const series = buildTakeHomeSeries(
      [salaryRow('2026-12', 5000, 0)],
      [expense('2026-12-01', 10)],
      '2026-12'
    );
    expect(series).toHaveLength(12);
    expect(series[0].month).toBe('2025-12');
    expect(series[11].month).toBe('2026-11');
    expect(series.every((row) => row.takeHome === null)).toBe(true);
    expect(series.every((row) => row.spending === null)).toBe(true);
  });

  it('works out a full month and a bonus month in cents', () => {
    const series = buildTakeHomeSeries(
      [salaryRow('2026-03', 5000, 0), salaryRow('2026-04', 5000, 2000)],
      [
        expense('2026-03-02', 0.1),
        expense('2026-03-03', 0.2),
        expense('2026-03-04', 100, { type: 'insurance' }),
        expense('2026-04-02', 1000),
      ],
      '2026-12'
    );
    expect(month(series, '2026-03')).toMatchObject({
      takeHome: 400000,
      spending: 30,
      insurance: 10000,
      saved: 389970,
    });
    expect(month(series, '2026-04')).toMatchObject({
      takeHome: 560000,
      saved: 460000,
    });
  });

  it('does not record salary for a month without one, or with a bonus alone', () => {
    const series = buildTakeHomeSeries(
      [salaryRow('2026-04', 0, 2000)],
      [expense('2026-03-02', 10), expense('2026-04-02', 10)],
      '2026-12'
    );
    for (const id of ['2026-03', '2026-04'])
      expect(month(series, id)).toMatchObject({ takeHome: null, saved: null });
  });

  it('does not record spending without a counted spending record', () => {
    const series = buildTakeHomeSeries(
      [salaryRow('2026-03', 5000, 0), salaryRow('2026-04', 5000, 0)],
      [
        expense('2026-04-01', 10, { kind: 'transfer' }),
        expense('2026-04-02', 10, { kind: 'card_repayment' }),
        expense('2026-04-03', 10, { type: 'insurance' }),
      ],
      '2026-12'
    );
    for (const id of ['2026-03', '2026-04'])
      expect(month(series, id)).toMatchObject({ spending: null, saved: null });
  });

  it('does not record a month whose shared split exceeds the amount', () => {
    const series = buildTakeHomeSeries(
      [salaryRow('2026-03', 5000, 0)],
      [
        expense('2026-03-02', 10, {
          splitType: 'shared',
          splits: [{ person: 'A', amount: 20, settled: false }],
        }),
      ],
      '2026-12'
    );
    expect(month(series, '2026-03').spending).toBeNull();
  });

  it('lets refunds take spending below zero', () => {
    const series = buildTakeHomeSeries(
      [salaryRow('2026-03', 5000, 0)],
      [
        expense('2026-03-02', 10),
        expense('2026-03-03', 30, { kind: 'refund' }),
      ],
      '2026-12'
    );
    expect(month(series, '2026-03')).toMatchObject({
      spending: -2000,
      saved: 402000,
    });
  });

  it('has take-home for January 2027', () => {
    const series = buildTakeHomeSeries(
      [salaryRow('2027-01', 5000, 0)],
      [],
      '2027-02'
    );
    expect(month(series, '2027-01').takeHome).toBe(400000);
  });
});

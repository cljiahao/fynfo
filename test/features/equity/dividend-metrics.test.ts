import {
  dividendSummary,
  incomeByYear,
  toSGD,
  totalSGD,
  trailing12MonthSGD,
  ttmDistributionsSGD,
  yieldOnCost,
} from '@/features/equity/lib/dividend-metrics';
import type { Holding } from '@/features/equity/lib/holdings';
import type { DividendData } from '@/features/equity/types';
import { describe, expect, it } from 'vitest';

const div = (over: Partial<DividendData>): DividendData => ({
  ticker: 'MLT',
  amount: 100,
  currency: 'SGD',
  date: '2026-05-30',
  ...over,
});

// USD -> SGD
const RATE = 1.35;

describe('toSGD', () => {
  it('passes SGD through unchanged', () => {
    expect(toSGD(100, 'SGD', RATE)).toBe(100);
  });
  it('converts USD by the rate', () => {
    expect(toSGD(100, 'USD', RATE)).toBeCloseTo(135);
  });
});

describe('totalSGD', () => {
  it('sums mixed-currency distributions in SGD', () => {
    const out = totalSGD(
      [
        div({ amount: 100, currency: 'SGD' }),
        div({ amount: 10, currency: 'USD' }),
      ],
      RATE
    );
    expect(out).toBeCloseTo(113.5);
  });
});

describe('incomeByYear', () => {
  it('groups by calendar year ascending', () => {
    const out = incomeByYear(
      [
        div({ date: '2025-03-01', amount: 40 }),
        div({ date: '2026-03-01', amount: 60 }),
        div({ date: '2026-09-01', amount: 10 }),
      ],
      RATE
    );
    expect(out).toEqual([
      { year: '2025', total: 40 },
      { year: '2026', total: 70 },
    ]);
  });
});

describe('trailing12MonthSGD', () => {
  const asOf = '2026-06-15';
  it('includes one year back minus a day, excludes exactly one year back and future rows', () => {
    const out = trailing12MonthSGD(
      [
        div({ date: '2025-06-16', amount: 1 }),
        div({ date: '2025-06-15', amount: 100 }),
        div({ date: '2026-06-16', amount: 100 }),
        div({ date: '2026-06-15', amount: 2, ticker: 'FCT' }),
      ],
      RATE,
      asOf
    );
    expect(out).toBe(3);
  });
  it('uses 28 Feb of the previous year when asOf is 29 Feb', () => {
    const out = trailing12MonthSGD(
      [
        div({ date: '2023-02-28', amount: 100 }),
        div({ date: '2023-03-01', amount: 5 }),
        div({ date: '2024-02-29', amount: 7 }),
      ],
      RATE,
      '2024-02-29'
    );
    expect(out).toBe(12);
  });
});

describe('dividendSummary', () => {
  const asOf = '2026-06-15';
  it('averages over completed years only, counting a gap year as zero', () => {
    const out = dividendSummary(
      [
        div({ date: '2023-05-01', amount: 300 }),
        div({ date: '2025-05-01', amount: 300 }),
        div({ date: '2026-02-01', amount: 1000 }),
        div({ date: '2026-12-01', amount: 5000 }),
      ],
      RATE,
      asOf
    );
    expect(out.fullYears).toBe(3);
    expect(out.averagePerYear).toBe(200);
    expect(out.totalToDate).toBe(1600);
    expect(out.trailing12m).toBe(1000);
  });
  it('has no average when the first dividend is in the current year', () => {
    const out = dividendSummary([div({ date: '2026-02-01' })], RATE, asOf);
    expect(out).toMatchObject({ averagePerYear: null, fullYears: 0 });
    expect(out.totalToDate).toBe(100);
  });
  it('returns zeros for no dividends or only future rows', () => {
    const empty = {
      totalToDate: 0,
      trailing12m: 0,
      averagePerYear: null,
      fullYears: 0,
    };
    expect(dividendSummary([], RATE, asOf)).toEqual(empty);
    expect(dividendSummary([div({ date: '2026-12-01' })], RATE, asOf)).toEqual(
      empty
    );
  });
});

describe('ttmDistributionsSGD', () => {
  it('sums only the ticker within the trailing 12 months of asOf', () => {
    const dividends = [
      // in window
      div({ ticker: 'MLT', date: '2025-07-01', amount: 30 }),
      // in window
      div({ ticker: 'MLT', date: '2026-05-01', amount: 40 }),
      // >12mo old
      div({ ticker: 'MLT', date: '2025-05-01', amount: 99 }),
      // future
      div({ ticker: 'MLT', date: '2026-07-01', amount: 99 }),
      // other ticker
      div({ ticker: 'FCT', date: '2026-05-01', amount: 99 }),
    ];
    expect(ttmDistributionsSGD(dividends, 'MLT', RATE, '2026-06-15')).toBe(70);
  });
});

describe('yieldOnCost', () => {
  const holding = (over: Partial<Holding>): Holding => ({
    ticker: 'MLT',
    market: 'SG',
    shares: 1000,
    totalBuyShares: 1000,
    avgBuyPrice: 2,
    costBasis: 2,
    ...over,
  });

  it('divides TTM income by cost of shares still held', () => {
    // cost = costBasis(2) * shares(1000) = 2000; 100 / 2000 = 0.05
    expect(yieldOnCost(100, holding({}))).toBeCloseTo(0.05);
  });

  it('returns 0 when there is no cost basis', () => {
    expect(yieldOnCost(100, holding({ costBasis: 0, shares: 0 }))).toBe(0);
  });
});

describe('the 12-month window', () => {
  const ttm = (date: string, asOf: string) =>
    ttmDistributionsSGD([div({ date })], 'MLT', RATE, asOf);
  const card = (date: string, asOf: string) =>
    trailing12MonthSGD([div({ date })], RATE, asOf);

  it.each([
    // [payment date, as of, counted]
    ['2027-03-01', '2028-02-29', 100],
    ['2027-02-28', '2028-02-29', 0],
    ['2027-03-01', '2028-02-28', 100],
    ['2027-02-28', '2028-02-28', 0],
    ['2025-06-15', '2026-06-15', 0],
    ['2025-06-16', '2026-06-15', 100],
    // A time of day never moves a payment out of its calendar day.
    ['2026-06-15T09:30:00Z', '2026-06-15', 100],
    ['2025-06-15T09:30:00Z', '2026-06-15', 0],
  ])('counts %s as of %s the same in both figures', (date, asOf, counted) => {
    expect(ttm(date, asOf)).toBe(counted);
    expect(card(date, asOf)).toBe(counted);
  });
});

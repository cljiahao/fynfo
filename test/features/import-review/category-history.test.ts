import type { ExpenseData, ExpenseType } from '@/features/expenses';
import { createCategoryHistory } from '@/features/import-review/lib/category-history';
import { describe, expect, it } from 'vitest';

let next = 0;
function saved(
  type: ExpenseType,
  date: string,
  extra: Partial<ExpenseData> = {}
): ExpenseData {
  next += 1;
  return {
    id: `e${next}`,
    date: `${date}T00:00:00.000Z`,
    type,
    item: 'Kopi Corner',
    info: '',
    amount: 4,
    splitType: 'self',
    splits: [],
    ...extra,
  };
}

const row = {
  description: 'KOPI CORNER 48213 SG',
  originalDescription: 'KOPI CORNER 48213 SG',
};
const lookup = (expenses: ExpenseData[], from = row) =>
  createCategoryHistory(expenses, '2026-10-31')(from);

describe('createCategoryHistory', () => {
  it('knows the one category used before', () => {
    expect(lookup([saved('food_drink', '2026-09-01')])).toEqual({
      status: 'known',
      category: 'food_drink',
    });
  });

  it('reports mixed categories with the most frequent one', () => {
    expect(
      lookup([
        saved('food_drink', '2026-01-01'),
        saved('food_drink', '2026-02-01'),
        saved('shopping', '2026-09-01'),
      ])
    ).toEqual({ status: 'mixed', category: 'food_drink' });
  });

  it('breaks a tie with the most recent category', () => {
    expect(
      lookup([
        saved('food_drink', '2026-01-01'),
        saved('shopping', '2026-09-01'),
      ])
    ).toEqual({ status: 'mixed', category: 'shopping' });
  });

  it('ignores "other"', () => {
    expect(lookup([saved('other', '2026-09-01')])).toEqual({ status: 'none' });
    expect(
      lookup([saved('other', '2026-09-01'), saved('food_drink', '2026-08-01')])
    ).toEqual({ status: 'known', category: 'food_drink' });
  });

  it('finds nothing for another merchant or no history', () => {
    expect(lookup([])).toEqual({ status: 'none' });
    expect(
      lookup([saved('food_drink', '2026-09-01', { item: 'Kopi House' })])
    ).toEqual({ status: 'none' });
  });

  it('covers the 12 months up to the statement end only', () => {
    expect(lookup([saved('food_drink', '2025-10-30')])).toEqual({
      status: 'none',
    });
    expect(lookup([saved('food_drink', '2026-11-01')])).toEqual({
      status: 'none',
    });
    expect(lookup([saved('food_drink', '2025-10-31')]).status).toBe('known');
    expect(lookup([saved('food_drink', '2026-10-31')]).status).toBe('known');
  });

  it('ignores records that are not purchases', () => {
    for (const kind of ['refund', 'transfer', 'card_repayment'] as const)
      expect(lookup([saved('food_drink', '2026-09-01', { kind })])).toEqual({
        status: 'none',
      });
  });

  it('tries the shown description before the bank text', () => {
    const renamed = {
      description: 'Morning coffee',
      originalDescription: 'KOPI CORNER 48213',
    };
    const bankText = saved('food_drink', '2026-09-01');
    expect(lookup([bankText], renamed)).toEqual({
      status: 'known',
      category: 'food_drink',
    });
    expect(
      lookup(
        [bankText, saved('shopping', '2026-09-01', { item: 'Morning Coffee' })],
        renamed
      )
    ).toEqual({ status: 'known', category: 'shopping' });
  });
});

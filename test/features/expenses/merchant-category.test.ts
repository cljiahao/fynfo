import { suggestCategoryForMerchant } from '@/features/expenses/lib/merchant-category';
import type { ExpenseData, ExpenseType } from '@/features/expenses/types';
import { normalizeMerchant } from '@/lib/merchant-name';
import { describe, expect, it } from 'vitest';

function row(type: ExpenseType, item: string, date: string): ExpenseData {
  return {
    id: `${type}-${item}-${date}`,
    date,
    type,
    item,
    info: '',
    amount: 1,
    splitType: 'self',
    splits: [],
  };
}

describe('normalizeMerchant', () => {
  it('trims, lowercases and collapses whitespace', () => {
    expect(normalizeMerchant('  Ya   KUN\tKaya  Toast ')).toBe(
      'ya kun kaya toast'
    );
  });
});

describe('suggestCategoryForMerchant', () => {
  it('returns null with no history or no match', () => {
    expect(suggestCategoryForMerchant('Cafe', [])).toBeNull();
    expect(
      suggestCategoryForMerchant('Cafe', [row('gift', 'Other', '2026-01-01')])
    ).toBeNull();
    expect(
      suggestCategoryForMerchant('  ', [row('gift', '', '2026-01-01')])
    ).toBeNull();
  });

  it('matches exactly after normalisation, never by prefix', () => {
    const rows = [row('transport', 'GRAB*A-12345', '2026-01-01')];
    expect(suggestCategoryForMerchant('grab', rows)).toBeNull();
    expect(suggestCategoryForMerchant(' grab*a-12345 ', rows)).toBe(
      'transport'
    );
  });

  it('picks the most frequent type', () => {
    const rows = [
      row('food_drink', 'Cafe', '2026-01-01'),
      row('groceries', 'cafe', '2026-02-01'),
      row('groceries', ' Cafe ', '2026-03-01'),
      row('travel', 'Cafe', '2026-04-01'),
    ];
    expect(suggestCategoryForMerchant('CAFE', rows)).toBe('groceries');
  });

  it('breaks ties by most recent', () => {
    const rows = [
      row('food_drink', 'Cafe', '2026-05-01'),
      row('groceries', 'Cafe', '2026-02-01'),
    ];
    expect(suggestCategoryForMerchant('Cafe', rows)).toBe('food_drink');
  });

  it('ignores other unless it is the only value', () => {
    const rows = [
      row('other', 'Cafe', '2026-01-01'),
      row('other', 'Cafe', '2026-02-01'),
      row('gift', 'Cafe', '2026-03-01'),
    ];
    expect(suggestCategoryForMerchant('Cafe', rows)).toBe('gift');
    expect(suggestCategoryForMerchant('Cafe', rows.slice(0, 2))).toBe('other');
  });
});

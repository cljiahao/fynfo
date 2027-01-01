import { tapCategory } from '@/features/expenses/lib/tap-category';
import type { ExpenseData, ExpenseType } from '@/features/expenses/types';
import type { MerchantRule } from '@/features/merchant-rules/types';
import { describe, expect, it } from 'vitest';

const rule = (over: Partial<MerchantRule> = {}): MerchantRule => ({
  id: '851af27a-e752-4aa5-8294-44b02bd911ca',
  label: 'Invented',
  enabled: true,
  matchMode: 'phrase',
  matchTexts: ['invented cafe'],
  bank: null,
  displayName: null,
  category: 'food_drink',
  ...over,
});

const past = (type: ExpenseType): ExpenseData => ({
  id: type,
  date: '2026-11-01T00:00:00.000Z',
  type,
  item: 'Invented Cafe',
  info: '',
  amount: 5,
  splitType: 'self',
  splits: [],
});

const categoryFor = (sources: Partial<Parameters<typeof tapCategory>[1]>) =>
  tapCategory('Invented Cafe', {
    rules: [],
    history: [],
    cat: null,
    ...sources,
  });

describe('tapCategory', () => {
  it('takes an any-bank rule over history and cat', () => {
    expect(
      categoryFor({
        rules: [rule()],
        history: [past('travel')],
        cat: 'gift',
      })
    ).toBe('food_drink');
  });

  it('ignores a bank-scoped rule', () => {
    expect(
      categoryFor({ rules: [rule({ bank: 'uob' })], history: [past('travel')] })
    ).toBe('travel');
  });

  it('takes history over cat', () => {
    expect(categoryFor({ history: [past('travel')], cat: 'gift' })).toBe(
      'travel'
    );
  });

  it('lets cat apply when history holds only other', () => {
    expect(categoryFor({ history: [past('other')], cat: 'gift' })).toBe('gift');
  });

  it('gives other when no source has a category', () => {
    expect(categoryFor({ history: [past('other')] })).toBe('other');
  });

  it('falls through a conflict without trying a lower tier', () => {
    const rules = [
      rule(),
      rule({ id: 'b', category: 'gift' }),
      rule({ id: 'c', matchMode: 'contains', category: 'bills' }),
    ];
    expect(categoryFor({ rules, history: [past('travel')] })).toBe('travel');
  });

  it('falls through a rule without a category', () => {
    const rules = [rule({ category: null, displayName: 'Renamed' })];
    expect(categoryFor({ rules, cat: 'gift' })).toBe('gift');
  });
});

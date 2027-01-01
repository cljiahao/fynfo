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

type Sources = {
  rules?: MerchantRule[];
  history?: ExpenseData[];
  cat?: ExpenseType | null;
};

const book = (
  rules: MerchantRule[] = [],
  builtInMerchants?: boolean
): NonNullable<Parameters<typeof tapCategory>[1]['rulebook']> => ({
  payload: {
    schemaVersion: 2,
    rules,
    requestId: '2f1c7a52-0d0e-4a4b-9a53-6f3a1f0a9c11',
    dismissed: [],
    ...(builtInMerchants === undefined ? {} : { builtInMerchants }),
  },
});

const categoryFor = ({ rules, history = [], cat = null }: Sources) =>
  tapCategory('Invented Cafe', { rulebook: book(rules), history, cat });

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

describe('tapCategory with the built-in list', () => {
  const listed = (
    over: Partial<Parameters<typeof tapCategory>[1]> = {},
    merchant = 'NETS FairPrice'
  ) =>
    tapCategory(merchant, {
      rulebook: book(),
      history: [],
      cat: 'gift',
      ...over,
    });

  const pastFairPrice = (type: ExpenseType) => ({
    ...past(type),
    item: 'NETS FairPrice',
  });

  it('takes the list over cat, also with no rulebook saved', () => {
    expect(listed()).toBe('groceries');
    expect(listed({ rulebook: null })).toBe('groceries');
    expect(listed({ rulebook: book([], true) })).toBe('groceries');
  });

  it('takes history over the list, ignoring other', () => {
    expect(listed({ history: [pastFairPrice('travel')] })).toBe('travel');
    expect(listed({ history: [pastFairPrice('other')] })).toBe('groceries');
  });

  it('takes a rule over the list', () => {
    const rules = [rule({ matchTexts: ['fairprice'], category: 'bills' })];
    expect(listed({ rulebook: book(rules) })).toBe('bills');
  });

  it('falls through a rule without a category to the list', () => {
    const rules = [
      rule({
        matchTexts: ['fairprice'],
        category: null,
        displayName: 'Renamed',
      }),
    ];
    expect(listed({ rulebook: book(rules) })).toBe('groceries');
  });

  it.each([
    ['switched off', { rulebook: book([], false) }],
    ['the rulebook unread', { rulebook: undefined }],
    ['history unread', { history: undefined }],
  ])('skips the list with %s', (_name, sources) => {
    expect(listed(sources)).toBe('gift');
    expect(listed({ ...sources, cat: null })).toBe('other');
  });
});

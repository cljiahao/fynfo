import {
  DEFAULT_RULE_FILTERS,
  DEFAULT_RULE_SORT,
  filterRules,
  RULE_SORT_KEYS,
  sortRules,
  type RuleFilters,
} from '@/features/merchant-rules/lib/rule-table';
import type { MerchantRule } from '@/features/merchant-rules/types';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/features/expenses', async () => ({
  EXPENSE_TYPE_LABELS: (await import('@/features/expenses/constants'))
    .EXPENSE_TYPE_LABELS,
}));

function rule(label: string, patch: Partial<MerchantRule>): MerchantRule {
  return {
    id: crypto.randomUUID(),
    label,
    enabled: true,
    matchMode: 'exact',
    matchTexts: [label.toUpperCase()],
    bank: null,
    displayName: null,
    category: 'other',
    ...patch,
  };
}
const rules = [
  rule('Cedar', { matchTexts: ['ZED STALL'], bank: 'uob', category: null }),
  rule('apple', {
    matchTexts: ['MIDDLE MART'],
    bank: 'dbs',
    category: 'groceries',
    displayName: 'Corner shop',
    enabled: false,
  }),
  rule('Birch', { matchTexts: ['ALPHA CAFE'], category: 'other' }),
];
const labels = (list: MerchantRule[]) => list.map((entry) => entry.label);
const filtered = (patch: Partial<RuleFilters>) =>
  labels(filterRules(rules, { ...DEFAULT_RULE_FILTERS, ...patch }));

describe('filterRules', () => {
  it('needs every word, in any order, across the searchable fields', () => {
    expect(filtered({ query: '  shop APPLE ' })).toEqual(['apple']);
    expect(filtered({ query: 'mart groceries' })).toEqual(['apple']);
    expect(filtered({ query: 'shop birch' })).toEqual([]);
    expect(filtered({ query: 'zed cedar' })).toEqual(['Cedar']);
  });
  it('does not search the placeholder of a rule without a category', () => {
    expect(filtered({ query: 'keep current' })).toEqual([]);
  });
  it('filters by bank, category and status', () => {
    expect(filtered({ bank: 'uob' })).toEqual(['Cedar']);
    expect(filtered({ bank: 'every' })).toEqual(['Birch']);
    expect(filtered({ category: 'groceries' })).toEqual(['apple']);
    expect(filtered({ category: 'none' })).toEqual(['Cedar']);
    expect(filtered({ status: 'paused' })).toEqual(['apple']);
    expect(filtered({ status: 'active' })).toEqual(['Cedar', 'Birch']);
    expect(filtered({ status: 'active', bank: 'dbs' })).toEqual([]);
  });
});

describe('sortRules', () => {
  it('defaults to rule name A to Z', () => {
    expect(labels(sortRules(rules, DEFAULT_RULE_SORT))).toEqual([
      'apple',
      'Birch',
      'Cedar',
    ]);
  });
  it('sorts every column both ways', () => {
    const ascending = {
      rule: ['apple', 'Birch', 'Cedar'],
      matches: ['Birch', 'apple', 'Cedar'],
      bank: ['Birch', 'apple', 'Cedar'],
      category: ['apple', 'Cedar', 'Birch'],
      status: ['Birch', 'Cedar', 'apple'],
    };
    for (const key of RULE_SORT_KEYS)
      expect(labels(sortRules(rules, { key, direction: 'asc' }))).toEqual(
        ascending[key]
      );
    expect(
      labels(sortRules(rules, { key: 'matches', direction: 'desc' }))
    ).toEqual(['Cedar', 'apple', 'Birch']);
    // The two active rules stay in name order.
    expect(
      labels(sortRules(rules, { key: 'status', direction: 'desc' }))
    ).toEqual(['apple', 'Birch', 'Cedar']);
  });
});

import {
  filterExpenses,
  filtersHiding,
  sortExpenses,
} from '@/features/expenses/lib/expense-table';
import type { ExpenseData } from '@/features/expenses/types';
import { describe, expect, it } from 'vitest';

const row = (over: Partial<ExpenseData>): ExpenseData => ({
  id: over.id ?? 'x',
  date: '2026-06-01',
  type: 'food_drink',
  item: 'Lunch',
  info: '',
  amount: 10,
  splitType: 'self',
  splits: [],
  ...over,
});

const capture = {
  v: 1 as const,
  card: 'DBS Altitude',
  at: '2026-06-01T12:00:00Z',
  sgd: true,
};

const noFilter = { searchQuery: '', typeFilter: 'all', splitFilter: 'all' };

describe('filterExpenses', () => {
  const list = [
    row({ id: 'a', type: 'food_drink', item: 'Sushi', splitType: 'shared' }),
    row({ id: 'b', type: 'transport', item: 'Grab', info: 'airport' }),
  ];

  it('shows spending, only the hidden kinds, or everything', () => {
    const mixed = [
      row({ id: 'e' }),
      row({ id: 'r', kind: 'refund' }),
      row({ id: 't', kind: 'transfer' }),
      row({ id: 'c', kind: 'card_repayment' }),
    ];
    expect(filterExpenses(mixed, noFilter)).toHaveLength(4);
    const ids = (showFilter: 'spending' | 'hidden') =>
      filterExpenses(mixed, { ...noFilter, showFilter }).map((e) => e.id);
    expect(ids('spending')).toEqual(['e', 'r']);
    expect(ids('hidden')).toEqual(['t', 'c']);
  });

  it('filters by source', () => {
    const mixed = [row({ id: 'tap', capture }), row({ id: 'typed' })];
    const ids = (sourceFilter: 'all' | 'captured' | 'other') =>
      filterExpenses(mixed, { ...noFilter, sourceFilter }).map((e) => e.id);
    expect(ids('all')).toEqual(['tap', 'typed']);
    expect(ids('captured')).toEqual(['tap']);
    expect(ids('other')).toEqual(['typed']);
  });

  it('filtersHiding clears the source filter', () => {
    const filters = { ...noFilter, sourceFilter: 'captured' as const };
    expect(filtersHiding(row({}), filters)).toEqual({ sourceFilter: 'all' });
    expect(filtersHiding(row({ capture }), filters)).toEqual({});
  });

  it('returns all rows with no active filters', () => {
    expect(filterExpenses(list, noFilter)).toHaveLength(2);
  });

  it('filters by type and by split', () => {
    expect(
      filterExpenses(list, { ...noFilter, typeFilter: 'transport' }).map(
        (e) => e.id
      )
    ).toEqual(['b']);
    expect(
      filterExpenses(list, { ...noFilter, splitFilter: 'shared' }).map(
        (e) => e.id
      )
    ).toEqual(['a']);
  });

  it('matches amounts without commas, and kind and category labels', () => {
    const big = [row({ id: 'big', amount: 1112, kind: 'refund' })];
    for (const searchQuery of ['1112.00', '12 refund', 'drink 111'])
      expect(filterExpenses(big, { ...noFilter, searchQuery })).toHaveLength(1);
  });

  it('never matches one word across two fields', () => {
    expect(
      filterExpenses(list, { ...noFilter, searchQuery: 'grabairport' })
    ).toEqual([]);
  });

  it('searches item, info, and the type label, case-insensitively', () => {
    expect(
      filterExpenses(list, { ...noFilter, searchQuery: 'SUSHI' }).map(
        (e) => e.id
      )
    ).toEqual(['a']);
    expect(
      filterExpenses(list, { ...noFilter, searchQuery: 'airport' }).map(
        (e) => e.id
      )
    ).toEqual(['b']);
  });
});

describe('sortExpenses', () => {
  const list = [
    row({ id: 'a', amount: 30, item: 'Beta' }),
    row({ id: 'b', amount: 10, item: 'Alpha' }),
    row({ id: 'c', amount: 20, item: 'Gamma' }),
  ];

  it('sorts by amount ascending and descending without mutating input', () => {
    const asc = sortExpenses(list, 'amount', 'asc').map((e) => e.id);
    const desc = sortExpenses(list, 'amount', 'desc').map((e) => e.id);
    expect(asc).toEqual(['b', 'c', 'a']);
    expect(desc).toEqual(['a', 'c', 'b']);
    expect(list.map((e) => e.id)).toEqual(['a', 'b', 'c']);
  });

  it('sorts by item label', () => {
    expect(sortExpenses(list, 'item', 'asc').map((e) => e.item)).toEqual([
      'Alpha',
      'Beta',
      'Gamma',
    ]);
  });
});

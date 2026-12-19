import type { ExpenseData } from '@/features/expenses';
import {
  matchSavedExpenses,
  unmatchedCaptures,
  type SavedMatchRow,
} from '@/features/import-review/lib/saved-matches';
import type { StatementCandidate } from '@/features/import-review/types';
import { describe, expect, it } from 'vitest';

function row(
  key: string,
  cents: number,
  date: string,
  extra: Partial<StatementCandidate> = {}
): SavedMatchRow {
  return {
    key,
    row: {
      id: key,
      source: [],
      date,
      description: 'STATEMENT TEXT',
      originalDescription: 'STATEMENT TEXT',
      manualMerchant: { description: false, category: false },
      amount: String(cents / 100),
      category: 'others',
      classification: 'expense',
      suggestedClassification: 'expense',
      classificationReason: '',
      isSummary: false,
      status: 'candidate',
      issues: [],
      ...extra,
    },
    input: { cents, date },
  };
}

function saved(
  id: string,
  amount: number,
  date: string,
  extra: Partial<ExpenseData> = {}
): ExpenseData {
  return {
    id,
    date: `${date}T04:00:00.000Z`,
    type: 'other',
    item: 'Saved item',
    info: '',
    amount,
    splitType: 'self',
    splits: [],
    ...extra,
  };
}

function tap(
  id: string,
  amount: number,
  date: string,
  sgd = true
): ExpenseData {
  return saved(id, amount, date, {
    item: 'Wallet merchant',
    capture: { v: 1, card: 'Any card', at: `${date}T04:00:00Z`, sgd },
  });
}

describe('matchSavedExpenses window and cents', () => {
  it('auto-skips a single SGD capture on any bank at 3 days', () => {
    const result = matchSavedExpenses(
      [row('r', 1250, '2026-12-23')],
      [tap('c', 12.5, '2026-12-20')]
    );
    expect(result.get('r')).toMatchObject({
      outcome: 'auto',
      match: { expenseId: 'c', captured: true },
    });
  });

  it('flags a capture at 4 days instead of skipping it', () => {
    const result = matchSavedExpenses(
      [row('r', 1250, '2026-12-24')],
      [tap('c', 12.5, '2026-12-20')]
    );
    expect(result.get('r')).toMatchObject({
      outcome: 'flag',
      match: { flag: 'check' },
    });
  });

  it('ignores a capture beyond the flag window', () => {
    expect(
      matchSavedExpenses(
        [row('r', 1250, '2026-12-29')],
        [tap('c', 12.5, '2026-12-20')]
      ).size
    ).toBe(0);
  });

  it('needs exact cents', () => {
    expect(
      matchSavedExpenses(
        [row('r', 1251, '2026-12-20')],
        [tap('c', 12.5, '2026-12-20')]
      ).size
    ).toBe(0);
  });

  it('flags a foreign-currency capture', () => {
    const result = matchSavedExpenses(
      [row('r', 1250, '2026-12-20')],
      [tap('c', 12.5, '2026-12-20', false)]
    );
    expect(result.get('r')).toMatchObject({ outcome: 'flag' });
  });

  it('never matches credits, refunds or summary rows', () => {
    const rows = [
      row('credit', 1250, '2026-12-20', { sourceCredit: true }),
      row('refund', 1250, '2026-12-20', { classification: 'refund' }),
      row('summary', 1250, '2026-12-20', { isSummary: true }),
    ];
    expect(matchSavedExpenses(rows, [tap('c', 12.5, '2026-12-20')]).size).toBe(
      0
    );
  });

  it('ignores refund-kind saved expenses', () => {
    expect(
      matchSavedExpenses(
        [row('r', 1250, '2026-12-20')],
        [saved('s', 12.5, '2026-12-20', { kind: 'refund' })]
      ).size
    ).toBe(0);
  });
});

describe('matchSavedExpenses assignment', () => {
  it('pairs 1:1 nearest date first', () => {
    const result = matchSavedExpenses(
      [row('far', 1000, '2026-12-22'), row('near', 1000, '2026-12-20')],
      [saved('s1', 10, '2026-12-20'), saved('s2', 10, '2026-12-23')]
    );
    expect(result.get('near')).toMatchObject({
      outcome: 'auto',
      match: { expenseId: 's1' },
    });
    expect(result.get('far')).toMatchObject({
      outcome: 'auto',
      match: { expenseId: 's2' },
    });
  });

  it('consumes a saved expense once', () => {
    const result = matchSavedExpenses(
      [row('a', 1000, '2026-12-20'), row('b', 1000, '2026-12-20')],
      [saved('s', 10, '2026-12-20', { item: 'STATEMENT TEXT' })]
    );
    expect([...result.keys()]).toEqual(['a']);
  });

  it('flags equal captured candidates instead of guessing', () => {
    const result = matchSavedExpenses(
      [row('r', 1000, '2026-12-20')],
      [tap('c1', 10, '2026-12-20'), tap('c2', 10, '2026-12-20')]
    );
    expect(result.get('r')).toMatchObject({
      outcome: 'flag',
      match: { flag: 'check' },
    });
  });

  it('flags every row tied for one capture', () => {
    const result = matchSavedExpenses(
      [row('a', 1000, '2026-12-20'), row('b', 1000, '2026-12-20')],
      [tap('c', 10, '2026-12-20')]
    );
    expect(result.get('a')).toMatchObject({ outcome: 'flag' });
    expect(result.get('b')).toMatchObject({ outcome: 'flag' });
  });

  it('lets claim-only rows consume without being reported', () => {
    const claim = { ...row('done', 1000, '2026-12-20'), claimOnly: true };
    const result = matchSavedExpenses(
      [claim, row('r', 1000, '2026-12-21')],
      [saved('s', 10, '2026-12-20')]
    );
    expect(result.has('done')).toBe(false);
    expect(result.has('r')).toBe(false);
  });
});

describe('matchSavedExpenses claims', () => {
  it('lets an attempted row keep its own expense against an unattempted twin', () => {
    const twin = row('twin', 1000, '2026-12-20');
    const claim = { ...row('imported', 1000, '2026-12-20'), claimOnly: true };
    const result = matchSavedExpenses(
      [twin, claim],
      [saved('s', 10, '2026-12-20', { item: 'STATEMENT TEXT' })]
    );
    expect(result.has('twin')).toBe(false);
    expect(result.size).toBe(0);
  });
});

describe('matchSavedExpenses quick-add and manual rows', () => {
  it('auto-skips a single candidate whatever the wording', () => {
    const result = matchSavedExpenses(
      [row('r', 1000, '2026-12-20')],
      [saved('s', 10, '2026-12-21', { item: 'Lunch' })]
    );
    expect(result.get('r')).toMatchObject({ outcome: 'auto' });
  });

  it('auto-skips among several candidates when merchants overlap', () => {
    const result = matchSavedExpenses(
      [row('r', 1000, '2026-12-20', { description: 'NETS COLD STORAGE 12' })],
      [
        saved('s1', 10, '2026-12-20', { item: 'Cold Storage' }),
        saved('s2', 10, '2026-12-20', { item: 'Taxi' }),
      ]
    );
    expect(result.get('r')).toMatchObject({
      outcome: 'auto',
      match: { expenseId: 's1' },
    });
  });

  it('flags several candidates without overlap as a possible duplicate', () => {
    const result = matchSavedExpenses(
      [row('r', 1000, '2026-12-20')],
      [
        saved('s1', 10, '2026-12-20', { item: 'Alpha' }),
        saved('s2', 10, '2026-12-20', { item: 'Bravo' }),
      ]
    );
    expect(result.get('r')).toMatchObject({
      outcome: 'flag',
      match: { flag: 'possible', defaultSkip: true },
    });
  });

  it('flags a candidate whose classification differs', () => {
    const result = matchSavedExpenses(
      [row('r', 1000, '2026-12-20')],
      [saved('s', 10, '2026-12-20', { kind: 'transfer' })]
    );
    expect(result.get('r')).toMatchObject({
      outcome: 'flag',
      match: { flag: 'possible', defaultSkip: false },
    });
  });

  it('does not use the capture card marker', () => {
    const result = matchSavedExpenses(
      [row('r', 1000, '2026-12-20')],
      [
        saved('s', 10, '2026-12-20', {
          capture: { v: 1, card: 'Old card', at: '', sgd: true },
        }),
      ]
    );
    expect(result.get('r')).toMatchObject({ outcome: 'auto' });
  });
});

describe('unmatchedCaptures', () => {
  const period = { from: '2026-12-01', to: '2026-12-31' };
  it('splits unconsumed captures by how late they are and skips others', () => {
    const result = unmatchedCaptures(
      [
        tap('a', 1, '2026-12-10'),
        tap('b', 1, '2026-12-31'),
        tap('c', 1, '2026-12-11'),
        tap('d', 1, '2027-01-05'),
        saved('e', 1, '2026-12-12'),
      ],
      new Set(['c']),
      period
    );
    expect(result.unmatched.map((e) => e.id)).toEqual(['a']);
    expect(result.maybeNotPosted.map((e) => e.id)).toEqual(['b']);
  });
});

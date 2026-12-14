import type { CardMapEntry, ExpenseData } from '@/features/expenses';
import {
  capturedImportMatches,
  unmatchedCaptures,
  type CapturedMatchRow,
} from '@/features/import-review/lib/captured-matches';
import { selectCardLabel } from '@/features/import-review/lib/card-label';
import type {
  DuplicateMatch,
  StatementCandidate,
} from '@/features/import-review/types';
import { describe, expect, it } from 'vitest';

const MAP: CardMapEntry[] = [
  { walletCard: 'DBS Altitude', bank: 'dbs', cardLabel: 'Altitude 1234' },
  { walletCard: 'DBS Live Fresh', bank: 'dbs', cardLabel: 'Fresh 5678' },
  { walletCard: 'Citi Rewards', bank: 'citibank', cardLabel: 'Rewards 9999' },
];
const LABEL = 'Altitude 1234';

function row(
  key: string,
  cents: number,
  date: string,
  extra: Partial<StatementCandidate> = {},
  bank: CapturedMatchRow['input']['bank'] = 'dbs'
): CapturedMatchRow {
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
    input: { bank, cents, date },
  };
}

function capture(
  id: string,
  amount: number,
  date: string,
  extra: Partial<ExpenseData> = {},
  card = 'DBS Altitude'
): ExpenseData {
  return {
    id,
    date: `${date}T04:00:00.000Z`,
    type: 'bills',
    item: 'Wallet merchant',
    info: '',
    amount,
    splitType: 'self',
    splits: [],
    capture: { v: 1, card, at: `${date}T04:00:00Z`, sgd: true },
    ...extra,
  };
}

const match = (
  rows: CapturedMatchRow[],
  captures: ExpenseData[],
  label: string | null = LABEL,
  existing?: Map<string, DuplicateMatch>
) => capturedImportMatches(rows, captures, label, MAP, existing);

describe('capturedImportMatches', () => {
  it('drops a row with equal cents on the same day, ignoring merchant text', () => {
    const result = match(
      [row('a', 1234, '2026-10-05')],
      [capture('c1', 12.34, '2026-10-05')]
    );
    expect(result.get('a')).toMatchObject({
      kind: 'captured',
      expenseId: 'c1',
      amount: 12.34,
    });
  });

  it('accepts one day either side and rejects two', () => {
    const captures = [capture('c1', 5, '2026-10-05')];
    expect(match([row('a', 500, '2026-10-06')], captures).size).toBe(1);
    expect(match([row('a', 500, '2026-10-04')], captures).size).toBe(1);
    expect(match([row('a', 500, '2026-10-07')], captures).size).toBe(0);
    expect(match([row('a', 500, '2026-10-03')], captures).size).toBe(0);
  });

  it('does not match an amount that differs by one cent', () => {
    expect(
      match(
        [row('a', 1235, '2026-10-05')],
        [capture('c1', 12.34, '2026-10-05')]
      ).size
    ).toBe(0);
  });

  it('does not match a pre-authorisation against the final amount', () => {
    expect(
      match([row('a', 6340, '2026-10-05')], [capture('c1', 80, '2026-10-05')])
        .size
    ).toBe(0);
  });

  it('skips a row that fits two captures, and both captures stay', () => {
    const result = match(
      [row('a', 500, '2026-10-05')],
      [capture('c1', 5, '2026-10-05'), capture('c2', 5, '2026-10-06')]
    );
    expect(result.size).toBe(0);
  });

  it('skips two rows competing for one capture', () => {
    const result = match(
      [row('a', 500, '2026-10-05'), row('b', 500, '2026-10-06')],
      [capture('c1', 5, '2026-10-05')]
    );
    expect(result.size).toBe(0);
  });

  it('skips the whole 2x2 group', () => {
    const result = match(
      [row('a', 500, '2026-10-05'), row('b', 500, '2026-10-05')],
      [capture('c1', 5, '2026-10-05'), capture('c2', 5, '2026-10-05')]
    );
    expect(result.size).toBe(0);
  });

  it('pairs unambiguous rows beside an ambiguous group', () => {
    const result = match(
      [
        row('a', 500, '2026-10-05'),
        row('b', 500, '2026-10-05'),
        row('c', 900, '2026-10-05'),
      ],
      [
        capture('c1', 5, '2026-10-05'),
        capture('c2', 5, '2026-10-05'),
        capture('c3', 9, '2026-10-05'),
      ]
    );
    expect([...result.keys()]).toEqual(['c']);
  });

  it('does nothing without a selected card label', () => {
    expect(
      match(
        [row('a', 500, '2026-10-05')],
        [capture('c1', 5, '2026-10-05')],
        null
      ).size
    ).toBe(0);
  });

  it('ignores a capture from a different card or an unmapped wallet card', () => {
    const rows = [row('a', 500, '2026-10-05')];
    expect(
      match(rows, [capture('c1', 5, '2026-10-05', {}, 'DBS Live Fresh')]).size
    ).toBe(0);
    expect(
      match(rows, [capture('c1', 5, '2026-10-05', {}, 'Unmapped Card')]).size
    ).toBe(0);
  });

  it('matches the wallet card case-insensitively', () => {
    expect(
      match(
        [row('a', 500, '2026-10-05')],
        [capture('c1', 5, '2026-10-05', {}, '  dbs altitude ')]
      ).size
    ).toBe(1);
  });

  it('never drops against a foreign-currency capture', () => {
    const foreign = capture('c1', 5, '2026-10-05');
    foreign.capture = { ...foreign.capture!, sgd: false };
    expect(match([row('a', 500, '2026-10-05')], [foreign]).size).toBe(0);
  });

  it('never drops an expense that has no capture marker', () => {
    const plain = capture('c1', 5, '2026-10-05');
    delete plain.capture;
    expect(match([row('a', 500, '2026-10-05')], [plain]).size).toBe(0);
  });

  it('keeps ineligible rows in review', () => {
    const captures = [capture('c1', 5, '2026-10-05')];
    const rows = [
      row('ambiguous', 500, '2026-10-05', {
        issues: ['Multiple amount columns are ambiguous; check the amount.'],
      }),
      row('credit', 500, '2026-10-05', { sourceCredit: true }),
      row('summary', 500, '2026-10-05', { isSummary: true }),
      row('repayment', 500, '2026-10-05', { classification: 'card_repayment' }),
      row('transfer', 500, '2026-10-05', { classification: 'transfer' }),
      row('refund', 500, '2026-10-05', { classification: 'refund' }),
    ];
    for (const entry of rows) expect(match([entry], captures).size).toBe(0);
  });

  it('covers DBS, Citi and HSBC only', () => {
    const rows = (bank: CapturedMatchRow['input']['bank']) => [
      row('a', 500, '2026-10-05', {}, bank),
    ];
    expect(
      match(
        rows('citibank'),
        [capture('c1', 5, '2026-10-05', {}, 'Citi Rewards')],
        'Rewards 9999'
      ).size
    ).toBe(1);
    for (const bank of ['uob', 'ocbc', 'dbs-app'] as const)
      expect(
        match(rows(bank as never), [capture('c1', 5, '2026-10-05')]).size
      ).toBe(0);
  });

  it('does not pair a row with a capture mapped to another bank', () => {
    expect(
      match(
        [row('a', 500, '2026-10-05', {}, 'citibank')],
        [capture('c1', 5, '2026-10-05')]
      ).size
    ).toBe(0);
  });

  describe('against an earlier duplicate match', () => {
    const rows = [row('a', 500, '2026-10-05')];
    const captures = [capture('c1', 5, '2026-10-05', { item: 'Lunch' })];

    it('stays in review when a different saved expense already matched', () => {
      const existing = new Map<string, DuplicateMatch>([
        ['a', { kind: 'saved', date: '2026-10-05', item: 'Other', amount: 5 }],
      ]);
      expect(match(rows, captures, LABEL, existing).size).toBe(0);
    });

    it('drops when the saved match is the capture itself', () => {
      const existing = new Map<string, DuplicateMatch>([
        ['a', { kind: 'saved', date: '2026-10-05', item: 'Lunch', amount: 5 }],
      ]);
      expect(match(rows, captures, LABEL, existing).size).toBe(1);
    });

    it('stays in review when another statement row already matched', () => {
      const existing = new Map<string, DuplicateMatch>([
        ['a', { kind: 'statement', rowId: 'z' } as unknown as DuplicateMatch],
      ]);
      expect(match(rows, captures, LABEL, existing).size).toBe(0);
    });
  });
});

describe('unmatchedCaptures', () => {
  const period = { from: '2026-10-01', to: '2026-10-31' };
  const list = (
    captures: ExpenseData[],
    consumed: string[] = [],
    label: string | null = LABEL
  ) => unmatchedCaptures(captures, new Set(consumed), label, MAP, period);

  it('lists captures no row consumed and ignores consumed ones', () => {
    const result = list(
      [capture('c1', 5, '2026-10-05'), capture('c2', 6, '2026-10-06')],
      ['c2']
    );
    expect(result.unmatched.map((e) => e.id)).toEqual(['c1']);
    expect(result.maybeNotPosted).toEqual([]);
  });

  it('puts captures from the last two days in the not-posted group', () => {
    const result = list([
      capture('c1', 5, '2026-10-29'),
      capture('c2', 5, '2026-10-30'),
      capture('c3', 5, '2026-10-31'),
    ]);
    expect(result.unmatched.map((e) => e.id)).toEqual(['c1']);
    expect(result.maybeNotPosted.map((e) => e.id)).toEqual(['c2', 'c3']);
  });

  it('excludes captures outside the period, other cards and unmarked expenses', () => {
    const plain = capture('c4', 5, '2026-10-05');
    delete plain.capture;
    const result = list([
      capture('c1', 5, '2026-09-30'),
      capture('c2', 5, '2026-11-01'),
      capture('c3', 5, '2026-10-05', {}, 'DBS Live Fresh'),
      plain,
    ]);
    expect(result.unmatched).toEqual([]);
    expect(result.maybeNotPosted).toEqual([]);
  });

  it('lists nothing without a card label', () => {
    const result = list([capture('c1', 5, '2026-10-05')], [], null);
    expect(result.unmatched).toEqual([]);
  });
});

describe('selectCardLabel', () => {
  it('offers only the chosen bank labels', () => {
    expect(selectCardLabel(MAP, 'dbs', 'dbs', LABEL)).toEqual({
      labels: ['Altitude 1234', 'Fresh 5678'],
      label: LABEL,
    });
  });

  it('clears the label when Auto-detect resolves to a bank that does not own it', () => {
    expect(selectCardLabel(MAP, 'auto', 'citibank', LABEL).label).toBeNull();
  });

  it('clears a label the card map no longer holds', () => {
    expect(selectCardLabel(MAP, 'auto', null, 'Gone 0000').label).toBeNull();
  });

  it('keeps a label that the resolved bank owns', () => {
    expect(selectCardLabel(MAP, 'auto', 'dbs', LABEL).label).toBe(LABEL);
  });
});

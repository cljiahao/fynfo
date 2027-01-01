import {
  NEEDS_YOU_REASON_LABELS,
  STATEMENT_DUPLICATE_ISSUE,
} from '@/features/import-review/constants';
import { groupByMerchant } from '@/features/import-review/lib/merchant-groups';
import { getRowReadiness } from '@/features/import-review/lib/row-readiness';
import type { StatementReconciliation } from '@/features/import-review/lib/statement-guards';
import type { StatementCandidate } from '@/features/import-review/types';
import type { MerchantMatch } from '@/features/merchant-rules';
import { describe, expect, it } from 'vitest';

const period = { from: '2026-10-01', to: '2026-10-31' };

function line(extra: Partial<StatementCandidate> = {}): StatementCandidate {
  return {
    id: '1:1',
    source: [{ page: 1, line: 1, text: '05 OCT KOPI CORNER 4.20' }],
    date: '2026-10-05',
    description: 'KOPI CORNER 48213',
    originalDescription: 'KOPI CORNER 48213',
    manualMerchant: { description: false, category: false },
    amount: '4.20',
    category: 'other',
    classification: 'expense',
    suggestedClassification: 'expense',
    classificationReason: '',
    isSummary: false,
    status: 'candidate',
    issues: [],
    ...extra,
  };
}

const unchecked: StatementReconciliation = {
  status: 'unchecked',
  scanned: false,
  matchedRowIds: new Set(),
};

const suggestion = (category: 'transport' | null): MerchantMatch => ({
  status: 'suggestion',
  tier: 'exact',
  rules: [],
  suggestion: { displayName: 'Kopi', category },
});

function readiness(extra: Partial<Parameters<typeof getRowReadiness>[0]> = {}) {
  return getRowReadiness({
    row: line(),
    period,
    duplicate: null,
    rule: { status: 'none' },
    history: { status: 'known', category: 'food_drink' },
    reconciliation: unchecked,
    ...extra,
  });
}

const needs = (reason: keyof typeof NEEDS_YOU_REASON_LABELS) => ({
  status: 'needs-you',
  reason,
  message: NEEDS_YOU_REASON_LABELS[reason],
});

describe('getRowReadiness', () => {
  it('is ready with the category from history', () => {
    expect(readiness()).toEqual({ status: 'ready', category: 'food_drink' });
  });

  it.each<[string, Partial<StatementCandidate>]>([
    ['unknown kind', { classification: 'unknown' }],
    ['refund', { classification: 'refund' }],
    ['transfer', { classification: 'transfer' }],
    ['card repayment', { classification: 'card_repayment' }],
    ['source credit', { sourceCredit: true }],
    ['summary line', { isSummary: true }],
  ])('needs him for a %s', (_name, extra) => {
    expect(readiness({ row: line(extra) })).toMatchObject(
      needs('not-purchase')
    );
  });

  it.each<[Partial<StatementCandidate>, RegExp]>([
    [{ date: '2026-09-30' }, /valid date/],
    [{ amount: '' }, /positive SGD amount/],
    [{ description: ' ' }, /description/],
    [{ issues: ['Multiple amounts'] }, /Multiple amounts/],
  ])('shows the issue text for %o', (extra, message) => {
    const result = readiness({ row: line(extra) });
    expect(result).toMatchObject({ reason: 'invalid', categoryOnly: false });
    expect(result.status === 'needs-you' && result.message).toMatch(message);
  });

  it('accepts a scanned line read well inside a matching block', () => {
    const reconciliation: StatementReconciliation = {
      status: 'matched',
      scanned: true,
      matchedRowIds: new Set(['1:1']),
    };
    expect(
      readiness({ row: line({ confidence: 95 }), reconciliation }).status
    ).toBe('ready');
    expect(
      readiness({ row: line({ confidence: 79 }), reconciliation })
    ).toMatchObject(needs('scanned'));
  });

  it('needs him for a scanned line with no matching total', () => {
    expect(readiness({ row: line({ confidence: 95 }) })).toMatchObject(
      needs('scanned')
    );
  });

  it('needs him for a possible duplicate of any kind', () => {
    expect(
      readiness({ duplicate: { kind: 'statement', rowId: '1:2' } })
    ).toMatchObject(needs('duplicate'));
    expect(
      readiness({
        duplicate: {
          kind: 'auto',
          expenseId: 'e1',
          date: '2026-10-05',
          item: 'Kopi',
          amount: 4.2,
          captured: true,
        },
      })
    ).toMatchObject(needs('duplicate'));
  });

  it('leaves the parser duplicate flag to the current match', () => {
    const row = line({ issues: [STATEMENT_DUPLICATE_ISSUE] });
    expect(readiness({ row }).status).toBe('ready');
  });

  it('lets a hand-set category settle two rules that disagree', () => {
    const rule: MerchantMatch = {
      status: 'conflict',
      tier: 'exact',
      rules: [],
    };
    const row = line({
      category: 'shopping',
      manualMerchant: { description: false, category: true },
    });
    expect(readiness({ row, rule })).toEqual({
      status: 'ready',
      category: row.category,
    });
  });

  it('passes a scanned line the owner has compared', () => {
    const row = line({ confidence: 40 });
    expect(readiness({ row, confirmed: true }).status).toBe('ready');
  });

  it('needs him for a new merchant or mixed categories', () => {
    expect(readiness({ history: { status: 'none' } })).toMatchObject({
      ...needs('new-merchant'),
      categoryOnly: true,
      suggestedCategory: null,
    });
    expect(
      readiness({ history: { status: 'mixed', category: 'food_drink' } })
    ).toMatchObject({
      ...needs('mixed-history'),
      categoryOnly: true,
      suggestedCategory: 'food_drink',
    });
  });

  it('prefers a rule to history', () => {
    expect(readiness({ rule: suggestion('transport') })).toEqual({
      status: 'ready',
      category: 'transport',
    });
  });

  it('lets history decide for a rule that only renames', () => {
    expect(readiness({ rule: suggestion(null) })).toEqual({
      status: 'ready',
      category: 'food_drink',
    });
  });

  it('prefers a hand-set category to a rule and history', () => {
    const row = line({
      category: 'shopping',
      manualMerchant: { description: false, category: true },
    });
    expect(
      readiness({
        row,
        rule: suggestion('transport'),
        history: { status: 'none' },
      })
    ).toEqual({ status: 'ready', category: 'shopping' });
  });

  it('is ready by the built-in list only when nothing else answers', () => {
    const builtIn = 'groceries';
    const ready = (category: string) => ({ status: 'ready', category });
    expect(readiness({ builtIn, history: { status: 'none' } })).toEqual(
      ready('groceries')
    );
    expect(
      readiness({
        builtIn,
        history: { status: 'none' },
        rule: suggestion(null),
      })
    ).toEqual(ready('groceries'));
    expect(readiness({ builtIn })).toEqual(ready('food_drink'));
    expect(readiness({ builtIn, rule: suggestion('transport') })).toEqual(
      ready('transport')
    );
    expect(
      readiness({
        builtIn,
        history: { status: 'mixed', category: 'food_drink' },
      })
    ).toMatchObject({
      reason: 'mixed-history',
      suggestedCategory: 'food_drink',
    });
    expect(
      readiness({
        builtIn,
        history: { status: 'none' },
        row: line({ confidence: 90 }),
      })
    ).toMatchObject({ reason: 'scanned' });
  });

  it('reports the first failing check only', () => {
    expect(
      readiness({
        row: line({ classification: 'unknown', amount: '' }),
        history: { status: 'none' },
      })
    ).toMatchObject({ reason: 'not-purchase', categoryOnly: false });
    expect(
      readiness({
        duplicate: { kind: 'statement', rowId: '1:2' },
        history: { status: 'none' },
      })
    ).toMatchObject({ reason: 'duplicate', categoryOnly: false });
  });
});

describe('groupByMerchant', () => {
  const entry = (
    extra: Partial<StatementCandidate>,
    history: Parameters<typeof getRowReadiness>[0]['history']
  ) => {
    const row = line(extra);
    return { row, readiness: readiness({ row, history }) };
  };

  it('groups category-only lines by merchant in statement order', () => {
    expect(
      groupByMerchant([
        entry({ id: 'a', description: 'BOOK NOOK 1111' }, { status: 'none' }),
        entry({ id: 'b' }, { status: 'mixed', category: 'food_drink' }),
        entry(
          { id: 'c', description: 'BOOK NOOK 2222', amount: '10.10' },
          { status: 'none' }
        ),
        entry({ id: 'd' }, { status: 'known', category: 'food_drink' }),
        entry({ id: 'e', amount: '' }, { status: 'none' }),
      ])
    ).toEqual([
      {
        key: 'book nook',
        merchant: 'BOOK NOOK 1111',
        rowIds: ['a', 'c'],
        count: 2,
        totalCents: 1430,
        suggestedCategory: null,
      },
      {
        key: 'kopi corner',
        merchant: 'KOPI CORNER 48213',
        rowIds: ['b'],
        count: 1,
        totalCents: 420,
        suggestedCategory: 'food_drink',
      },
    ]);
  });
});

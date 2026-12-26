import {
  createImportInput,
  statementImportMatches,
  transferPairHints,
} from '@/features/import-review/lib/import-selection';
import { rowCents } from '@/features/import-review/lib/statement-guards';
import { parseStatementLines } from '@/features/import-review/lib/statement-parser';
import type { StatementCandidate } from '@/features/import-review/types';
import { describe, expect, it } from 'vitest';

const ID = '3f2b8c1e-5d4a-4e6b-9a7c-1b2d3e4f5a6b';
const period = { from: '2025-12-01', to: '2026-01-14' };

function parse(...rows: string[]): StatementCandidate[] {
  return parseStatementLines(
    ['UOB SGD billed', ...rows].map((text, index) => ({
      page: 1,
      line: index + 1,
      text,
    })),
    'uob',
    period
  );
}

describe('createImportInput kinds', () => {
  it.each([
    ['REFUND SHOP SGD 5.00 CR', 'refund', 500],
    ['TRANSFER TO SAVINGS SGD 200.00', 'transfer', 20000],
    ['CARD PAYMENT SGD 100.00 CR', 'card_repayment', 10000],
  ] as const)('saves %s with its suggested kind', (text, kind, cents) => {
    const [row] = parse(`20 DEC ${text}`);
    const input = createImportInput(row, 'uob', period, ID);
    expect(input).toMatchObject({ classification: kind, cents });
  });

  it('blocks other credits, unknown rows and summaries', () => {
    const rows = parse(
      '20 DEC MARKET SGD 3.00 CR',
      '20 DEC PAYMENT SGD 12.30',
      '20 DEC TOTAL BALANCE SGD 100.00'
    );
    expect(rows.map((row) => row.classification)).toEqual([
      'other_credit',
      'unknown',
      'unknown',
    ]);
    for (const row of rows)
      expect(createImportInput(row, 'uob', period, ID)).toBeNull();
  });

  it('unblocks a reclassified credit, but not a refund without a credit', () => {
    const [credit, debit] = parse(
      '20 DEC MARKET SGD 3.00 CR',
      '20 DEC PAYMENT SGD 12.30'
    );
    expect(
      createImportInput(
        { ...credit, classification: 'refund' },
        'uob',
        period,
        ID
      )
    ).toMatchObject({ classification: 'refund', cents: 300 });
    expect(
      createImportInput(
        { ...debit, classification: 'refund' },
        'uob',
        period,
        ID
      )
    ).toBeNull();
    expect(
      createImportInput(
        { ...debit, classification: 'transfer' },
        'uob',
        period,
        ID
      )
    ).toMatchObject({ classification: 'transfer', cents: 1230 });
  });

  it('keeps hyphenated and REFUND-only debits blocked as refunds', () => {
    const rows = parse(
      '20 DEC 7-ELEVEN FAST-PAYMENT SGD 5.00',
      '20 DEC REFUND SHOP SGD 5.00'
    );
    for (const row of rows) {
      expect(row.sourceCredit).toBeUndefined();
      expect(
        createImportInput(
          { ...row, classification: 'refund' },
          'uob',
          period,
          ID
        )
      ).toBeNull();
    }
  });

  it('saves CR, minus, parentheses and trailing CR rows as refunds', () => {
    const rows = parse(
      '20 DEC SHOP A SGD 5.00 CR',
      '20 DEC SHOP B SGD -6.00',
      '20 DEC SHOP C SGD (7.00)',
      '20 DEC AMAZON REFUND 8.00 CR'
    );
    expect(rows.map((row) => row.sourceCredit)).toEqual([
      true,
      true,
      true,
      true,
    ]);
    const inputs = rows.map((row) =>
      createImportInput({ ...row, classification: 'refund' }, 'uob', period, ID)
    );
    expect(inputs.map((input) => input?.cents)).toEqual([500, 600, 700, 800]);
  });

  it('does not read credit words in the description as a credit', () => {
    const rows = parse(
      '20 DEC VISA CREDIT CARD ANNUAL FEE SGD 120.00',
      '20 DEC CREDIT KARMA SGD 9.99'
    );
    expect(rows.map((row) => row.sourceCredit)).toEqual([undefined, undefined]);
    expect(rows.map((row) => rowCents(row))).toEqual([12000, 999]);
  });

  it('records a credit source in the note without losing the user note', () => {
    const [row] = parse('20 DEC SHOP A SGD 5.00 CR');
    const refund = { ...row, classification: 'refund' } as const;
    expect(createImportInput(refund, 'uob', period, ID)?.note).toBe(
      'Source: credit'
    );
    expect(
      createImportInput({ ...refund, note: 'gift' }, 'uob', period, ID)?.note
    ).toBe('gift (Source: credit)');
    const [debit] = parse('20 DEC SHOP A SGD 5.00');
    expect(createImportInput(debit, 'uob', period, ID)?.note).toBeUndefined();
  });

  it('drops splits from a non-expense row', () => {
    const [row] = parse('20 DEC TRANSFER TO SAVINGS SGD 200.00');
    const input = createImportInput(
      {
        ...row,
        splits: [{ person: 'Sam', amount: 100 }],
      } as StatementCandidate,
      'uob',
      period,
      ID
    );
    expect(input?.splits).toBeUndefined();
  });
});

describe('statementImportMatches', () => {
  it('compares only rows of the same kind', () => {
    const [purchase, refund, other] = parse(
      '20 DEC SHOP SGD 42.00',
      '20 DEC SHOP SGD 42.00 CR',
      '20 DEC SHOP SGD 42.00'
    ).map((row, index) =>
      createImportInput(
        index === 1 ? { ...row, classification: 'refund' } : row,
        'uob',
        period,
        ID
      )
    );
    const matches = statementImportMatches([
      { key: 'purchase', input: purchase! },
      { key: 'refund', input: refund! },
      { key: 'other', input: other! },
    ]);
    expect(matches.get('purchase')).toBe('other');
    expect(matches.get('other')).toBe('purchase');
    expect(matches.has('refund')).toBe(false);
  });
});

describe('merchant name comparison', () => {
  it('pairs a decomposed accent with the composed spelling', () => {
    const [composed, decomposed] = parse(
      '20 DEC CAF\u00c9 SGD 4.00',
      '20 DEC CAFE\u0301 SGD 4.00'
    ).map((row) => createImportInput(row, 'uob', period, ID));
    const matches = statementImportMatches([
      { key: 'composed', input: composed! },
      { key: 'decomposed', input: decomposed! },
    ]);
    expect(matches.get('composed')).toBe('decomposed');
  });
});

describe('transferPairHints', () => {
  it('pairs a debit and a credit of equal amount within three days', () => {
    const rows = parse('20 DEC SHOP A SGD 40.00', '23 DEC SHOP B SGD 40.00 CR');
    expect(transferPairHints(rows)).toEqual(
      new Map([
        [rows[0].id, rows[1].id],
        [rows[1].id, rows[0].id],
      ])
    );
  });

  it('does not pair at four days, for unequal amounts or in the same direction', () => {
    expect(
      transferPairHints(
        parse('20 DEC SHOP A SGD 40.00', '24 DEC SHOP B SGD 40.00 CR')
      ).size
    ).toBe(0);
    expect(
      transferPairHints(
        parse('20 DEC SHOP A SGD 40.00', '21 DEC SHOP B SGD 40.01 CR')
      ).size
    ).toBe(0);
    expect(
      transferPairHints(
        parse('20 DEC SHOP A SGD 40.00', '21 DEC SHOP B SGD 40.00')
      ).size
    ).toBe(0);
  });

  it('pairs the closest counterpart one-to-one', () => {
    const rows = parse(
      '20 DEC SHOP A SGD 40.00',
      '22 DEC SHOP B SGD 40.00 CR',
      '20 DEC SHOP C SGD 40.00 CR',
      '21 DEC SHOP D SGD 40.00'
    );
    const hints = transferPairHints(rows);
    expect(hints.get(rows[0].id)).toBe(rows[2].id);
    expect(hints.get(rows[2].id)).toBe(rows[0].id);
    expect(hints.get(rows[1].id)).toBe(rows[3].id);
    expect(hints.get(rows[3].id)).toBe(rows[1].id);
  });

  it('skips refund rows and summaries', () => {
    expect(
      transferPairHints(
        parse('20 DEC SHOP A SGD 40.00', '21 DEC REFUND SHOP A SGD 40.00 CR')
      ).size
    ).toBe(0);
  });
});

import { detectStatementBank } from '@/features/import-review/lib/statement-bank-detect';
import { reconcileStatement } from '@/features/import-review/lib/statement-guards';
import { LAYOUT_PRECEDENCE } from '@/features/import-review/lib/statement-layouts';
import { dbsLayout } from '@/features/import-review/lib/statement-layouts/dbs';
import { dbsAppLayout } from '@/features/import-review/lib/statement-layouts/dbs-app';
import { paylahLayout } from '@/features/import-review/lib/statement-layouts/paylah';
import {
  parseStatementLines,
  statementTotalBlocks,
  UnsupportedStatementError,
} from '@/features/import-review/lib/statement-parser';
import { detectStatementPeriod } from '@/features/import-review/lib/statement-period';
import { describe, expect, it } from 'vitest';

const period = { from: '2026-08-01', to: '2026-09-05' };

function pages(...perPage: string[][]) {
  return perPage.flatMap((texts, p) =>
    texts.map((text, index) => ({
      page: p + 1,
      line: index + 1,
      text,
      confidence: 95,
    }))
  );
}

const HEADER = [
  'Transaction history',
  'August 2026-September 2026',
  'TEST HOLDER NAME',
  '1 EXAMPLE ROAD SINGAPORE 000000',
  'SAMPLE CARD 0000 1111 2222 3333',
  'Available balance SGD 7,777.77',
  'Credit limit SGD 8,888.88',
  'Transactions as of: 07 Sep 2026',
  'DBS Points 4321',
];
const page1 = [
  ...HEADER,
  'Sat, 29 Aug 2026 .......... SGD -9.75',
  'EXAMPLE CAFE SINGAPORE SG .......... SGD -4.25',
  'SAMPLE MARKET SG .......... SGD -5.50',
  'Fri, 28 Aug 2026 .......... SGD +200.56',
  'BILL PAYMENT - DBS INTERNET/WIRELESS .......... SGD +203.56',
  'Page 1 of 2',
];
const page2 = [
  'Fri, 28 Aug 2026 .......... SGD +200.56',
  'LONG MERCHANT NAME .......... SGD -3.00',
  'SINGAPORE SG',
  'Thu, 27 Aug 2026 .......... SGD -1,234.56',
  'BIG SHOP SG .......... SGD -1,234.56',
  'Page 2 of 2',
];
const text = pages(page1, page2);

describe('DBS/POSB app history layout', () => {
  const rows = parseStatementLines(text, 'dbs-app', period);

  it('takes each row date from the day band above it', () => {
    expect(rows.map((row) => [row.date, row.description, row.amount])).toEqual([
      ['2026-08-29', 'EXAMPLE CAFE SINGAPORE SG', '4.25'],
      ['2026-08-29', 'SAMPLE MARKET SG', '5.50'],
      ['2026-08-28', 'BILL PAYMENT - DBS INTERNET/WIRELESS', '203.56'],
      ['2026-08-28', 'LONG MERCHANT NAME SINGAPORE SG', '3.00'],
      ['2026-08-27', 'BIG SHOP SG', '1234.56'],
    ]);
  });

  it('never turns a day band or page footer into a row', () => {
    const joined = rows.flatMap((row) => row.source.map((l) => l.text)).join();
    expect(joined).not.toMatch(/Page \d of|Sat, 29|Fri, 28/);
  });

  it('inverts the sign: minus is spending, plus is a credit', () => {
    expect(rows.map((row) => row.classification)).toEqual([
      'expense',
      'expense',
      'other_credit',
      'expense',
      'expense',
    ]);
    const credit = rows[2];
    expect(credit.sourceCredit).toBe(true);
    expect(credit.issues.length).toBeGreaterThan(0);
    expect(credit.status).not.toBe('candidate');
    expect(rows[0].sourceCredit).toBeUndefined();
  });

  it('never guesses a missing sign as a debit', () => {
    const [row] = parseStatementLines(
      pages([
        ...HEADER,
        'Sat, 29 Aug 2026 .......... SGD -4.25',
        'MYSTERY SHOP SG .......... SGD 4.25',
      ]),
      'dbs-app',
      period
    );
    expect(row.amount).toBe('');
    expect(row.status).toBe('unresolved');
  });

  it('ignores header lines before the first band and never leaks them', () => {
    const serialized = JSON.stringify(rows);
    for (const secret of [
      'TEST HOLDER',
      'EXAMPLE ROAD',
      '0000 1111 2222 3333',
      '7,777.77',
      '8,888.88',
      '4321',
      'Points',
    ])
      expect(serialized).not.toContain(secret);
    expect(rows).toHaveLength(5);
  });

  it('drops a wrapped line that precedes any row', () => {
    const result = parseStatementLines(
      pages([
        ...HEADER,
        'Sat, 29 Aug 2026 .......... SGD -4.25',
        'ORPHAN WRAP',
        'ONLY CAFE SG .......... SGD -4.25',
      ]),
      'dbs-app',
      period
    );
    expect(result.map((row) => row.description)).toEqual(['ONLY CAFE SG']);
  });
});

describe('DBS/POSB app history detection', () => {
  it('claims every page of an app export', () => {
    expect([...dbsAppLayout.detect(text)]).toEqual([1, 2]);
  });

  it('tolerates OCR noise in the title and weekday', () => {
    const noisy = pages([
      'TRANSACTION  HISTORY x',
      'SaI, 29 Aug 2026 .......... SGD -4.25',
    ]);
    expect(dbsAppLayout.detect(noisy).size).toBe(1);
    expect(
      dbsAppLayout.detect(
        pages(['Transaction history', '29 Aug 2026 SGD -4.25'])
      ).size
    ).toBe(1);
  });

  it('needs both the title and a day band', () => {
    expect(dbsAppLayout.detect(pages(HEADER)).size).toBe(0);
    expect(
      dbsAppLayout.detect(pages(['Sat, 29 Aug 2026 SGD -4.25'])).size
    ).toBe(0);
  });

  it('does not treat a merchant row mentioning a date as a band', () => {
    expect(
      dbsAppLayout.detect(
        pages(['Transaction history', 'EVENT 29 Aug 2026 TICKET SG SGD -4.25'])
      ).size
    ).toBe(0);
  });

  it('is empty on DBS e-statement and PayLah text, which never claim it either', () => {
    const dbs = pages([
      'DBS TEST CARDS',
      'DATE DESCRIPTION AMOUNT (S$)',
      '02 OCT EXAMPLE CAFE SINGAPORE 5.50',
    ]);
    const paylah = pages([
      'PayLah! Statement',
      'DBS Bank Ltd',
      'DATE DESCRIPTION AMOUNT',
      '02 Oct EXAMPLE CAFE SINGAPORE 5.50 DB',
    ]);
    expect(dbsAppLayout.detect(dbs).size).toBe(0);
    expect(dbsAppLayout.detect(paylah).size).toBe(0);
    expect(dbsLayout.detect(text).size).toBe(0);
    expect(paylahLayout.detect(text).size).toBe(0);
  });

  it('auto-selects the app bank and ranks it above plain DBS', () => {
    expect(detectStatementBank(text)).toEqual({
      status: 'match',
      bank: 'dbs-app',
    });
    expect(LAYOUT_PRECEDENCE).toContainEqual({
      winner: 'dbs-app',
      loser: 'dbs',
    });
  });

  it('tells a user who picked plain DBS about the app option', () => {
    expect(() => parseStatementLines(text, 'dbs', period)).toThrow(
      UnsupportedStatementError
    );
    expect(() => parseStatementLines(text, 'dbs', period)).toThrow(
      /DBS\/POSB app history/
    );
  });
});

describe('DBS/POSB app history period', () => {
  it('spans the first to the last day band as a printed period', () => {
    expect(detectStatementPeriod(text, 'dbs-app')).toEqual({
      period: { from: '2026-08-27', to: '2026-08-29' },
      basis: 'printed-period',
    });
  });

  it('is null without a parseable band', () => {
    expect(dbsAppLayout.period?.(pages(HEADER))).toBeNull();
  });
});

describe('DBS/POSB app history day totals', () => {
  it('matches when each day sums to its band', () => {
    const rows = parseStatementLines(text, 'dbs-app', period);
    const blocks = statementTotalBlocks(text, 'dbs-app');
    expect(blocks.map((block) => block.totalCents)).toEqual([
      975, -20056, 123456,
    ]);
    expect(reconcileStatement(rows, blocks)).toMatchObject({
      status: 'matched',
    });
  });

  it('flags a misread amount without blocking the rows', () => {
    const misread = text.map((line) =>
      line.text.startsWith('SAMPLE MARKET')
        ? { ...line, text: 'SAMPLE MARKET SG .......... SGD -6.50' }
        : line
    );
    const rows = parseStatementLines(misread, 'dbs-app', period);
    const result = reconcileStatement(
      rows,
      statementTotalBlocks(misread, 'dbs-app')
    );
    expect(result).toMatchObject({ status: 'mismatch' });
    expect(rows).toHaveLength(5);
  });

  it('reads an unsigned band total as spending when every row is a debit', () => {
    const lost = pages([
      ...HEADER,
      'Sat, 29 Aug 2026 SGD 4.25',
      'CAFE SG SGD -4.25',
    ]);
    const blocks = statementTotalBlocks(lost, 'dbs-app');
    expect(blocks.map((block) => block.totalCents)).toEqual([425]);
    expect(
      reconcileStatement(parseStatementLines(lost, 'dbs-app', period), blocks)
    ).toMatchObject({ status: 'matched' });
  });

  it('skips an unsigned band that has a credit row', () => {
    const lost = pages([
      'Transaction history',
      'Sat, 29 Aug 2026 SGD 4.25',
      'CAFE SG SGD -9.25',
      'REFUND SG SGD +5.00',
    ]);
    expect(statementTotalBlocks(lost, 'dbs-app')).toEqual([]);
  });

  it('keeps a signed band total as printed', () => {
    const signed = pages([
      'Transaction history',
      'Sat, 29 Aug 2026 SGD +4.25',
      'REFUND SG SGD +4.25',
    ]);
    expect(
      statementTotalBlocks(signed, 'dbs-app').map((block) => block.totalCents)
    ).toEqual([-425]);
  });
});

describe('DBS/POSB app history with OCR misreads', () => {
  const noisyPage1 = [
    '9gDBsS rose Transaction history',
    '* August 2026-September 2026',
    'Transactions as of:',
    'DBS Points',
    'Sat, 29 Aug 2026 sap -4.25',
    'EXAMPLE CAFE SINGAPORE SG sGb -4.25',
    'Fri, 28 Aug 2026 seb 199.31',
    'BILL PAYMENT - DBS INTERNET/WIRELESS seb +203.56',
    'BUS/MRT 123456789 SINGAPORE SG sch -1.99',
    'BUS/MRT 123456789 SINGAPORE SG seh 1.99',
    'Page 1 of 2',
  ];
  const noisyPage2 = [
    'Fri, 28 Aug 2026 seb 199.31',
    'ACME SAP 12.00 SHOP SG sep -2.00',
    'Thu, 27 Aug 2026 SGD -2.10',
    'COLD STORAGE -NOVENA SINGAPORE SG SGD -2.10',
    'Page 2 of 2',
  ];
  const noisy = pages(noisyPage1, noisyPage2);
  const rows = parseStatementLines(noisy, 'dbs-app', period);

  it('claims both pages and auto-detects the app bank', () => {
    expect([...dbsAppLayout.detect(noisy)]).toEqual([1, 2]);
    expect(detectStatementBank(noisy)).toEqual({
      status: 'match',
      bank: 'dbs-app',
    });
  });

  it('reads the period from the earliest and latest band', () => {
    expect(detectStatementPeriod(noisy, 'dbs-app')).toEqual({
      period: { from: '2026-08-27', to: '2026-08-29' },
      basis: 'printed-period',
    });
  });

  it('keeps bands out of the rows and reads each amount', () => {
    expect(rows.map((row) => [row.date, row.description, row.amount])).toEqual([
      ['2026-08-29', 'EXAMPLE CAFE SINGAPORE SG', '4.25'],
      ['2026-08-28', 'BILL PAYMENT - DBS INTERNET/WIRELESS', '203.56'],
      ['2026-08-28', 'BUS/MRT 123456789 SINGAPORE SG', '1.99'],
      ['2026-08-28', 'BUS/MRT 123456789 SINGAPORE SG', ''],
      ['2026-08-28', 'ACME SAP', '2.00'],
      ['2026-08-27', 'COLD STORAGE -NOVENA SINGAPORE SG', '2.10'],
    ]);
  });

  it('sends a row that lost its sign to review instead of saving it', () => {
    const lost = rows[3];
    expect(lost.amount).toBe('');
    expect(lost.status).toBe('unresolved');
    expect(rows[2].classification).toBe('expense');
    expect(rows[1].sourceCredit).toBe(true);
  });

  it('does not split a description that mentions SAP mid-text', () => {
    const grouped = dbsAppLayout.groupRows(noisy, dbsAppLayout.detect(noisy));
    expect(grouped.map(([row]) => row.text)).toContainEqual(
      expect.stringContaining('ACME SAP 12.00 SHOP SG SGD 2.00')
    );
    expect(grouped).toHaveLength(6);
  });

  it('skips the unsigned credit-net band total and keeps signed ones', () => {
    expect(
      statementTotalBlocks(noisy, 'dbs-app').map((block) => block.totalCents)
    ).toEqual([425, 210]);
  });

  it('ignores a misread currency token outside the amount column', () => {
    const word = (text: string, x: number) => ({ text, x, confidence: 90 });
    const withWords = [
      {
        page: 1,
        line: 1,
        text: 'Transaction history',
        words: [word('Transaction', 40), word('history', 120)],
      },
      {
        page: 1,
        line: 2,
        text: 'Sat, 29 Aug 2026 sap -4.25',
        words: [
          word('Sat,', 40),
          word('29', 80),
          word('Aug', 100),
          word('2026', 130),
          word('sap', 515),
          word('-4.25', 540),
        ],
      },
      {
        page: 1,
        line: 3,
        text: 'SAP 12.00',
        words: [word('SAP', 40), word('12.00', 90)],
      },
    ];
    expect(dbsAppLayout.detect(withWords).size).toBe(1);
    expect(
      dbsAppLayout.groupRows(withWords, dbsAppLayout.detect(withWords))
    ).toHaveLength(0);
  });
});

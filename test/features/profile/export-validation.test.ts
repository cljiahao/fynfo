import { expenseCaptureMarkerSchema } from '@/features/expenses/lib/capture';
import { EXPORT_REVIEW_MAX_BYTES } from '@/features/profile/lib/export-review-constants';
import { reviewExportJson } from '@/features/profile/lib/export-validation';
import { guardReviewJson } from '@/features/profile/lib/json-review-guard';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const fixture = readFileSync(
  resolve('docs/audit/pdf-import-fixtures/export-v3-synthetic.json'),
  'utf8'
);
function sample() {
  return JSON.parse(fixture) as {
    version: number;
    app: string;
    exportedAt: string;
    data: {
      profile: {
        birthYear: number | null;
        isNsman: boolean;
        residencyStatus: string;
      } | null;
      snapshots: {
        id: string;
        entries: { category: string; account: string; amount: number }[];
      }[];
      expenses: {
        id: string;
        date: string;
        type: string;
        item: string;
        info: string;
        amount: number;
        splitType: string;
        splits: { person: string; amount: number; settled: boolean }[];
      }[];
      salary: { id: string; salary: number; bonus: number }[];
      taxReliefs: { year: number; reliefKey: string; amount: number }[];
      trades: {
        id?: string;
        date: string;
        broker: string;
        ticker: string;
        action: string;
        shares: number;
        price: number;
        fees: number;
        isCdp?: boolean;
        isPO?: boolean;
      }[];
      dividends?: {
        id?: string;
        date: string;
        ticker: string;
        amount: number;
        currency: string;
      }[];
      plannerSettings: {
        emergencyMonths: number;
        warChestMonths: number;
        titheEnabled: boolean;
        tithePct: number;
        allowanceEnabled: boolean;
        allowancePct: number;
      } | null;
      scenarios?: {
        id: string;
        creationRequestId: string;
        revision: string;
        createdAt: string;
        updatedAt: string;
        payload: {
          schemaVersion: number;
          name: string;
          model: string;
          currency: string;
          capturedAt: string;
          sourceSnapshotMonth?: string;
          inputs: {
            salary: number;
            expenses: number;
            emergencyMonths: number;
            warChestMonths: number;
            titheEnabled: boolean;
            tithePctInput: number;
            allowanceEnabled: boolean;
            allowancePctInput: number;
            currentSavings: number;
            currentBonds: number;
          };
        };
      }[];
    };
  };
}
type Fixture = ReturnType<typeof sample>;

it('accepts and ignores a legacy recurring section in versions 5 to 7', () => {
  const template = {
    definition: { id: 'synthetic', name: 'Frozen bill' },
    archived: true,
    occurrences: [],
  };
  const base = sample();
  for (const version of [5, 6, 7]) {
    const file = {
      ...base,
      version,
      data: { ...base.data, merchantRules: [], recurringTemplates: [template] },
    };
    const result = reviewExportJson(JSON.stringify(file));
    expect(result).toMatchObject({ ok: true, summary: { version } });
    expect(JSON.stringify(result)).not.toContain('Frozen');
    expect(result.ok && result.summary.counts).not.toHaveProperty(
      'recurringTemplates'
    );
  }
  expect(
    reviewExportJson(
      JSON.stringify({
        ...base,
        version: 5,
        data: { ...base.data, merchantRules: [] },
      })
    ).ok
  ).toBe(true);
});

it('limits a review to 10,000 rows including nested entries', () => {
  const file = sample();
  file.data.snapshots[0].entries = Array.from({ length: 9988 }, () => ({
    category: 'savings',
    account: '',
    amount: 0,
  }));
  expect(reviewExportJson(JSON.stringify(file)).ok).toBe(true);
  file.data.snapshots[0].entries.push(
    ...Array.from({ length: 12 }, () => ({
      category: 'savings',
      account: '',
      amount: 0,
    }))
  );
  expect(reviewExportJson(JSON.stringify(file))).toMatchObject({
    ok: false,
    error: expect.stringContaining('10,000-row'),
  });
});
function review(mutator: (file: Fixture) => void) {
  const file = sample();
  mutator(file);
  return reviewExportJson(JSON.stringify(file));
}

it.each([
  ['household', { householdMonthlyDeduction: 500, householdReserve: 9000 }],
  ['buffer and insurance', { expenseBufferPct: 10, insurancePctInput: 3 }],
])('accepts a scenario with %s inputs', (_, extra) => {
  const result = review((file) => {
    const { payload } = file.data.scenarios![0];
    payload.model = 'allocation-cpf-v2';
    Object.assign(payload.inputs, extra);
  });
  expect(result.ok).toBe(true);
});

describe('income lines in exports', () => {
  it('accepts the new lines shape and legacy rows in the same file', () => {
    const file = sample();
    file.data.salary = [
      {
        id: '2026-01',
        salary: 9000,
        bonus: 2000,
        lines: [
          { id: 'a', type: 'salary', label: 'Acme', amount: 5000 },
          { id: 'b', type: 'salary', label: 'Beta', amount: 4000 },
          { id: 'c', type: 'bonus', label: 'AWS', amount: 2000 },
          { id: 'd', type: 'one_time', label: 'Freelance', amount: 500 },
        ],
        recurring: 9000,
        oneTime: 500,
        total: 11500,
      },
      { id: '2026-02', salary: 5000, bonus: 0 },
    ] as unknown as typeof file.data.salary;
    const result = reviewExportJson(JSON.stringify(file));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.summary.counts.salary).toBe(2);
  });

  it('rejects an unknown line type', () => {
    const file = sample();
    file.data.salary = [
      {
        id: '2026-01',
        salary: 1,
        bonus: 0,
        lines: [{ id: 'a', type: 'tip', label: 'x', amount: 1 }],
      },
    ] as unknown as typeof file.data.salary;
    expect(reviewExportJson(JSON.stringify(file)).ok).toBe(false);
  });
});

describe('local export read contract', () => {
  it('summarizes all nine nonempty domains without returning confidential values', () => {
    const result = reviewExportJson(fixture);
    expect(result).toEqual({
      ok: true,
      summary: {
        version: 3,
        exportedAt: '2026-10-11T08:00:00.000Z',
        counts: {
          profile: 1,
          snapshots: 1,
          expenses: 1,
          salary: 1,
          taxReliefs: 1,
          trades: 1,
          dividends: 1,
          plannerSettings: 1,
          scenarios: 1,
          merchantRules: null,
        },
        warnings: ['Versions 1–3 do not include merchant rules.'],
      },
    });
    expect(JSON.stringify(result)).not.toContain('Synthetic');
    expect(JSON.stringify(result)).not.toContain('1234.56');
  });
  it.each([1, 2])('marks absent legacy domains for version %s', (version) => {
    const result = review((file) => {
      file.version = version;
      delete file.data.scenarios;
      if (version === 1) delete file.data.dividends;
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.summary.counts.scenarios).toBeNull();
      expect(result.summary.counts.dividends).toBe(version === 1 ? null : 1);
      expect(result.summary.warnings.length).toBe(version === 1 ? 3 : 2);
    }
  });
  it('supports null singleton domains and empty arrays', () => {
    const result = review((file) => {
      file.data.profile = null;
      file.data.plannerSettings = null;
      file.data.snapshots = [];
      file.data.expenses = [];
      file.data.salary = [];
      file.data.taxReliefs = [];
      file.data.trades = [];
      file.data.dividends = [];
      file.data.scenarios = [];
    });
    expect(result.ok).toBe(true);
    if (result.ok)
      expect(Object.values(result.summary.counts)).toEqual([
        ...Array(9).fill(0),
        null,
      ]);
  });
  it('preserves supported whitespace, optional trade IDs, decimal and year-zero month values', () => {
    const file = sample();
    file.data.snapshots[0].id = '0000-01';
    file.data.snapshots[0].entries[0].account = '  Synthetic  ';
    file.data.expenses[0].info = '  Unicode café 😀  ';
    file.data.expenses[0].amount = 30.251;
    delete file.data.trades[0].id;
    delete file.data.dividends?.[0].id;
    const content = JSON.stringify(file);
    expect(reviewExportJson(content).ok).toBe(true);
    expect(JSON.stringify(file)).toBe(content);
  });
  it.each([
    [
      'future version',
      (f: Fixture) => {
        f.version = 6;
      },
    ],
    [
      'wrong app',
      (f: Fixture) => {
        f.app = 'other';
      },
    ],
    [
      'missing current scenarios',
      (f: Fixture) => {
        delete f.data.scenarios;
      },
    ],
    [
      'missing current dividends',
      (f: Fixture) => {
        delete f.data.dividends;
      },
    ],
    [
      'invalid export timestamp',
      (f: Fixture) => {
        f.exportedAt = '2026-02-30T00:00:00Z';
      },
    ],
    [
      'invalid record date',
      (f: Fixture) => {
        f.data.expenses[0].date = '2026-02-30';
      },
    ],
    [
      'invalid timestamp suffix',
      (f: Fixture) => {
        f.data.trades[0].date = '2026-09-01Tjunk';
      },
    ],
    [
      'negative expense',
      (f: Fixture) => {
        f.data.expenses[0].amount = -1;
      },
    ],
    [
      'unknown expense type',
      (f: Fixture) => {
        f.data.expenses[0].type = 'unknown';
      },
    ],
    [
      'overflow shared allocation',
      (f: Fixture) => {
        f.data.expenses[0].splits[0].amount = 31;
      },
    ],
    [
      'unsafe shared cents',
      (f: Fixture) => {
        f.data.expenses[0].amount = 1e20;
      },
    ],
    [
      'self expense with stale splits',
      (f: Fixture) => {
        f.data.expenses[0].splitType = 'self';
      },
    ],
    [
      'invalid currency',
      (f: Fixture) => {
        f.data.dividends![0].currency = 'EUR';
      },
    ],
    [
      'ticker transform needed',
      (f: Fixture) => {
        f.data.trades[0].ticker = ' d05.si ';
      },
    ],
    [
      'scenario name transform needed',
      (f: Fixture) => {
        f.data.scenarios![0].payload.name = ' Synthetic ';
      },
    ],
    [
      'scenario upper revision bound',
      (f: Fixture) => {
        f.data.scenarios![0].revision = '9223372036854775808';
      },
    ],
    [
      'scenario zero revision',
      (f: Fixture) => {
        f.data.scenarios![0].revision = '0';
      },
    ],
    [
      'scenario input bound',
      (f: Fixture) => {
        f.data.scenarios![0].payload.inputs.salary = 1e10;
      },
    ],
    [
      'oversize general string',
      (f: Fixture) => {
        f.data.expenses[0].info = 'x'.repeat(4097);
      },
    ],
    [
      'duplicate expense',
      (f: Fixture) => {
        f.data.expenses.push(f.data.expenses[0]);
      },
    ],
    [
      'duplicate snapshot month',
      (f: Fixture) => {
        f.data.snapshots.push(f.data.snapshots[0]);
      },
    ],
    [
      'duplicate salary month',
      (f: Fixture) => {
        f.data.salary.push(f.data.salary[0]);
      },
    ],
    [
      'duplicate relief identity',
      (f: Fixture) => {
        f.data.taxReliefs.push(f.data.taxReliefs[0]);
      },
    ],
    [
      'duplicate trade identity',
      (f: Fixture) => {
        f.data.trades.push(f.data.trades[0]);
      },
    ],
    [
      'duplicate dividend identity',
      (f: Fixture) => {
        f.data.dividends!.push(f.data.dividends![0]);
      },
    ],
    [
      'duplicate scenario ID',
      (f: Fixture) => {
        f.data.scenarios!.push({
          ...f.data.scenarios![0],
          creationRequestId: '20000000-0000-4000-8000-000000000001',
        });
      },
    ],
    [
      'duplicate scenario request ID',
      (f: Fixture) => {
        f.data.scenarios!.push({
          ...f.data.scenarios![0],
          id: '20000000-0000-4000-8000-000000000001',
        });
      },
    ],
    [
      'scenario capacity',
      (f: Fixture) => {
        f.data.scenarios = Array(11).fill(f.data.scenarios![0]);
      },
    ],
  ])('rejects %s', (_name, mutate) => {
    expect(review(mutate).ok).toBe(false);
  });
  it('does not disclose unknown field names or values in diagnostics', () => {
    const file = JSON.parse(fixture) as Record<string, unknown>;
    file['SYNTHETIC-SECRET-NAME'] = 'SYNTHETIC-SECRET-VALUE';
    const result = reviewExportJson(JSON.stringify(file));
    expect(result.ok).toBe(false);
    expect(JSON.stringify(result)).not.toContain('SYNTHETIC-SECRET');
  });
  it('accepts same relief key in another year and equal trades without IDs', () => {
    expect(
      review((f) => {
        f.data.taxReliefs.push({ ...f.data.taxReliefs[0], year: 2025 });
        delete f.data.trades[0].id;
        f.data.trades.push({ ...f.data.trades[0] });
      }).ok
    ).toBe(true);
  });
  it('counts nested rows at the limit and rejects one extra', () => {
    const file = sample();
    file.data.snapshots[0].entries = Array.from({ length: 9990 }, () => ({
      category: 'savings',
      account: '',
      amount: 0,
    }));
    expect(reviewExportJson(JSON.stringify(file)).ok).toBe(true);
    file.data.snapshots[0].entries.push({
      category: 'savings',
      account: '',
      amount: 0,
    });
    expect(reviewExportJson(JSON.stringify(file)).ok).toBe(false);
  });
  it('bounds bytes before parsing, including multibyte UTF-8', () => {
    expect(reviewExportJson(' '.repeat(EXPORT_REVIEW_MAX_BYTES + 1)).ok).toBe(
      false
    );
    expect(
      reviewExportJson('😀'.repeat(EXPORT_REVIEW_MAX_BYTES / 4 + 1))
    ).toMatchObject({ ok: false, error: expect.stringContaining('1 MiB') });
  });
  it('rejects numeric overflow rather than treating it as a finite amount', () => {
    expect(reviewExportJson(fixture.replace('1234.56', '1e400')).ok).toBe(
      false
    );
  });
});

describe('JSON ambiguity and depth guard', () => {
  it.each([
    '{"app":"fynfo","app":"other"}',
    '{"app":1,"\\u0061pp":2}',
    '{"x":{"key":1,"key":2}}',
    '{"x":[{"a":1,"a":2}]}',
  ])('rejects repeated object keys: %s', (text) => {
    expect(() => guardReviewJson(text)).toThrow();
  });
  it('allows repeated keys in independent objects and punctuation/escaped quotes in strings', () => {
    expect(() => guardReviewJson('[{"a":"\\\"{,}"},{"a":1}]')).not.toThrow();
  });
  it('accepts 32 nested containers and rejects 33', () => {
    expect(() =>
      guardReviewJson('['.repeat(32) + '0' + ']'.repeat(32))
    ).not.toThrow();
    expect(() =>
      guardReviewJson('['.repeat(33) + '0' + ']'.repeat(33))
    ).toThrow();
  });
  it.each(['', '{', '{"app":', '{"app":"unterminated}', 'null', '[]'])(
    'fails malformed/unsupported envelope: %s',
    (content) => {
      expect(reviewExportJson(content).ok).toBe(false);
    }
  );
});

it('reviews version 4 merchant rules, rejects missing/duplicate/invalid rules and exposes legacy absence', () => {
  const base = JSON.parse(fixture);
  const rule = {
    id: '851af27a-e752-4aa5-8294-44b02bd911ca',
    label: 'Synthetic merchant',
    enabled: true,
    matchMode: 'exact',
    matchText: 'MARKET',
    bank: null,
    displayName: 'Market',
    category: 'groceries',
  };
  const file = {
    ...base,
    version: 4,
    data: { ...base.data, merchantRules: [rule] },
  };
  const good = reviewExportJson(JSON.stringify(file));
  expect(good).toMatchObject({
    ok: true,
    summary: {
      version: 4,
      counts: { merchantRules: 1 },
      warnings: [],
    },
  });
  expect(JSON.stringify(good)).not.toContain('MARKET');
  for (const merchantRules of [
    [rule, rule],
    [{ ...rule, category: 'bad' }],
    [{ ...rule, amount: 1 }],
  ])
    expect(
      reviewExportJson(
        JSON.stringify({ ...file, data: { ...file.data, merchantRules } })
      ).ok
    ).toBe(false);
  expect(reviewExportJson(JSON.stringify({ ...base, version: 4 })).ok).toBe(
    false
  );
  expect(reviewExportJson(fixture)).toMatchObject({
    ok: true,
    summary: { counts: { merchantRules: null } },
  });
});

it('accepts a kind on exported expenses and still reads files without one', () => {
  const base = sample();
  const withKind = {
    ...base,
    version: 6,
    data: {
      ...base.data,
      merchantRules: [],
      recurringTemplates: [],
      expenses: base.data.expenses.map((e) => ({
        ...e,
        splitType: 'self',
        splits: [],
        kind: 'refund',
      })),
    },
  };
  expect(reviewExportJson(JSON.stringify(withKind)).ok).toBe(true);
  expect(reviewExportJson(JSON.stringify(base)).ok).toBe(true);
  const bad = {
    ...withKind,
    data: {
      ...withKind.data,
      expenses: withKind.data.expenses.map((e) => ({ ...e, kind: 'bogus' })),
    },
  };
  expect(reviewExportJson(JSON.stringify(bad)).ok).toBe(false);
});

it('validates the capture marker on exported expenses', () => {
  const base = sample();
  const marker = {
    v: 1,
    card: 'DBS Altitude',
    at: '2026-10-08T12:00:00Z',
    sgd: true,
  };
  const withCapture = (capture: unknown) =>
    JSON.stringify({
      ...base,
      version: 6,
      data: {
        ...base.data,
        merchantRules: [],
        recurringTemplates: [],
        expenses: base.data.expenses.map((e) => ({ ...e, capture })),
      },
    });
  expect(reviewExportJson(withCapture(marker)).ok).toBe(true);
  expect(reviewExportJson(withCapture({ ...marker, v: 2 })).ok).toBe(false);
  expect(reviewExportJson(withCapture({ v: 1, card: 'x', sgd: true })).ok).toBe(
    false
  );
  expect(reviewExportJson(JSON.stringify(base)).ok).toBe(true);
});

it('accepts exactly the capture markers the expenses schema accepts', () => {
  const base = sample();
  const marker = { v: 1, at: '2026-10-08T12:00:00+08:00', sgd: true };
  const samples: unknown[] = [
    marker,
    { ...marker, card: '' },
    { ...marker, card: 'DBS Altitude' },
    { ...marker, card: 'x'.repeat(200) },
    { ...marker, card: 'x'.repeat(201) },
    { ...marker, card: null },
    { ...marker, card: 5 },
    { ...marker, v: 2 },
    { ...marker, at: '2026-10-08T12:00:00' },
    { ...marker, sgd: 'yes' },
    { v: 1, at: marker.at },
    { ...marker, extra: true },
  ];
  const accepted = samples.map((capture) => {
    const file = {
      ...base,
      version: 6,
      data: {
        ...base.data,
        merchantRules: [],
        recurringTemplates: [],
        expenses: base.data.expenses.map((e) => ({ ...e, capture })),
      },
    };
    return reviewExportJson(JSON.stringify(file)).ok;
  });
  expect(accepted).toEqual(
    samples.map((s) => expenseCaptureMarkerSchema.safeParse(s).success)
  );
  expect(accepted.filter(Boolean)).toHaveLength(4);
});

it('accepts and ignores a legacy card map section in a version 7 export', () => {
  const base = sample();
  const file = (cardMap: unknown) =>
    JSON.stringify({
      ...base,
      version: 7,
      data: {
        ...base.data,
        merchantRules: [],
        recurringTemplates: [],
        cardMap,
      },
    });
  const entry = { walletCard: 'DBS Altitude', bank: 'dbs' };
  const reviewed = reviewExportJson(file([entry]));
  expect(reviewed).toMatchObject({
    ok: true,
    summary: { version: 7, warnings: [] },
  });
  expect(reviewExportJson(file([])).ok).toBe(true);
  expect(reviewExportJson(file('not a list')).ok).toBe(false);
  expect(reviewExportJson(file(Array(50).fill(entry))).ok).toBe(true);
  expect(reviewExportJson(file(Array(51).fill(entry))).ok).toBe(false);
  expect(
    reviewExportJson(JSON.stringify({ ...JSON.parse(file([])), version: 6 })).ok
  ).toBe(false);
});

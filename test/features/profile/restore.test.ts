import {
  expenseCaptureMarkerSchema,
  type ExpenseCaptureMarker,
} from '@/features/expenses/lib/capture';
import {
  MERCHANT_RULE_LIMITS,
  matchMerchantRules,
  upgradeRuleV1,
  type MerchantRule,
  type MerchantRuleV1,
  type MerchantRulebookPayload,
} from '@/features/merchant-rules';
import { restorePersonalData } from '@/features/profile/actions/restore-actions';
import { openBackup, sealBackup } from '@/features/profile/lib/backup-envelope';
import {
  buildExportEnvelope,
  type ExportData,
} from '@/features/profile/lib/export-data';
import { parseExportJson } from '@/features/profile/lib/export-validation';
import { buildRestorePayload } from '@/features/profile/lib/restore-payload';
import { encryptPayload } from '@/lib/crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { salaryRow } from '../../helpers/salary-fixture';

const guard = vi.hoisted(() => ({
  rpc: vi.fn(),
  upsert: vi.fn(),
  locked: false,
}));
vi.mock('@/lib/action-guard', () => ({
  requireActionContext: async () => {
    if (guard.locked) throw new Error('Vault is locked.');
    return {
      userId: 'user-1',
      dek: Buffer.alloc(32, 7),
      supabase: {
        rpc: guard.rpc,
        from: (table: string) => ({
          upsert: (row: unknown, options: unknown) =>
            guard.upsert(table, row, options),
        }),
      },
    };
  },
}));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn() } }));

const RULE_ID = '11111111-1111-4111-8111-111111111111';
const SCENARIO_ID = '33333333-3333-4333-8333-333333333333';
const REQUEST_ID = '44444444-4444-4444-8444-444444444444';

const data: ExportData = {
  profile: { birthYear: 1990, isNsman: true, residencyStatus: 'resident' },
  snapshots: [
    {
      id: '2026-01',
      entries: [{ category: 'savings', account: 'DBS', amount: 1200.5 }],
    },
  ],
  expenses: [
    {
      id: 'e1',
      date: '2026-01-05',
      type: 'food_drink',
      item: 'Lunch',
      info: 'with team',
      amount: 30,
      splitType: 'shared',
      splits: [{ person: 'Sam', amount: 10, settled: false }],
    },
    {
      id: 'e2',
      date: '2026-01-06',
      type: 'other',
      item: 'Card payment',
      info: '',
      amount: 50,
      splitType: 'self',
      splits: [],
      kind: 'card_repayment',
      capture: {
        v: 1,
        card: 'DBS Altitude',
        at: '2026-01-06T12:00:00Z',
        sgd: true,
      },
    },
  ],
  salary: [salaryRow('2026-01', 5000, 1000)],
  taxReliefs: [{ year: 2026, reliefKey: 'cpf', amount: 1000 }],
  trades: [
    {
      id: 't1',
      date: '2026-01-02',
      broker: 'moomoo',
      ticker: 'D05',
      market: 'SG',
      action: 'buy',
      shares: 10,
      price: 30.5,
      fees: 1,
      isCdp: false,
      isPO: false,
    },
  ],
  dividends: [
    {
      id: 'd1',
      ticker: 'D05',
      date: '2026-02-01',
      amount: 4.5,
      currency: 'SGD',
    },
  ],
  plannerSettings: {
    emergencyMonths: 3,
    warChestMonths: 9,
    titheEnabled: true,
    tithePct: 10,
    allowanceEnabled: false,
    allowancePct: 5,
  },
  scenarios: [
    {
      id: SCENARIO_ID,
      creationRequestId: REQUEST_ID,
      revision: '2',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
      payload: {
        schemaVersion: 1,
        name: 'Base',
        model: 'allocation-flat-cpf-v1',
        currency: 'SGD',
        capturedAt: '2026-01-01T00:00:00.000Z',
        inputs: {
          salary: 5000,
          expenses: 2000,
          emergencyMonths: 3,
          warChestMonths: 9,
          titheEnabled: true,
          tithePctInput: 10,
          allowanceEnabled: false,
          allowancePctInput: 5,
          currentSavings: 1000,
          currentBonds: 0,
        },
      },
    },
  ],
  merchantRules: [
    {
      id: RULE_ID,
      label: 'Coffee',
      enabled: true,
      matchMode: 'phrase',
      matchTexts: ['kopi'],
      bank: null,
      displayName: 'Kopi',
      category: 'food_drink',
    },
  ],
  dismissedRuleTexts: [],
};

function v1Rule(index: number, matchText = `shop ${index}`) {
  return {
    id: `11111111-1111-4111-8111-${String(index).padStart(12, '0')}`,
    label: `Rule ${index}`,
    enabled: true,
    matchMode: 'starts',
    matchText,
    bank: null,
    displayName: null,
    category: 'food_drink',
  } satisfies MerchantRuleV1;
}

/** A file as versions 4 to 7 wrote it: single-text rules and no dismissals. */
function oldFile(version: 4 | 5 | 6 | 7, rules: MerchantRuleV1[]) {
  const { dismissedRuleTexts: _, ...rest } = data;
  return {
    version,
    app: 'fynfo',
    exportedAt: '2026-12-01T00:00:00.000Z',
    data: { ...rest, merchantRules: rules },
  };
}

/** The rulebook a restore of `file` would store, or null for none. */
function restoredBook(file: unknown): unknown {
  const result = parseExportJson(JSON.stringify(file));
  if (!result.ok) throw new Error(result.error);
  const { payload } = buildRestorePayload(result.envelope, {
    encrypt: (plain) => plain,
    newId: () => REQUEST_ID,
  });
  const book = payload.merchant_rulebook as { payload: string } | null;
  return book && JSON.parse(book.payload);
}

const version8 = (changes: Partial<ExportData>) =>
  buildExportEnvelope(
    { ...data, merchantRules: [], ...changes },
    '2026-12-01T00:00:00.000Z'
  );

function parsedEnvelope() {
  const result = parseExportJson(
    JSON.stringify(buildExportEnvelope(data, '2026-12-01T00:00:00.000Z'))
  );
  if (!result.ok) throw new Error(result.error);
  return result;
}

let counter = 0;
const deps = {
  encrypt: (plain: string) => `enc(${plain})`,
  newId: () => `00000000-0000-4000-8000-${String(++counter).padStart(12, '0')}`,
};

beforeEach(() => {
  counter = 0;
  guard.locked = false;
  guard.rpc.mockReset();
  guard.upsert.mockReset();
  guard.upsert.mockResolvedValue({ error: null });
});

describe('export to restore round trip', () => {
  it('survives seal, open and validation with every domain count intact', async () => {
    const sealed = await sealBackup(
      buildExportEnvelope(data, '2026-12-01T00:00:00.000Z'),
      'correct horse battery'
    );
    const opened = await openBackup(sealed, 'correct horse battery');
    const result = parseExportJson(JSON.stringify(opened));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.summary.version).toBe(8);
    expect(result.summary.counts).toMatchObject({
      snapshots: 1,
      expenses: 2,
      salary: 1,
      taxReliefs: 1,
      trades: 1,
      dividends: 1,
      scenarios: 1,
      merchantRules: 1,
    });
  });
});

describe('scenario restore', () => {
  const [saved] = data.scenarios;
  const scenarios: ExportData['scenarios'] = [
    saved,
    {
      ...saved,
      id: '33333333-3333-4333-8333-333333333334',
      creationRequestId: '44444444-4444-4444-8444-444444444445',
      payload: {
        ...saved.payload,
        model: 'allocation-cpf-v2',
        inputs: {
          ...saved.payload.inputs,
          expenseBufferPct: 10,
          insurancePctInput: 3,
        },
      },
    },
    {
      ...saved,
      id: '33333333-3333-4333-8333-333333333335',
      creationRequestId: '44444444-4444-4444-8444-444444444446',
      payload: {
        ...saved.payload,
        inputs: {
          ...saved.payload.inputs,
          householdMonthlyDeduction: 500,
          householdReserve: 9000,
        },
      },
    },
  ];

  it.each([
    [7, { ...oldFile(7, []), data: { ...oldFile(7, []).data, scenarios } }],
    [8, version8({ scenarios })],
  ])('keeps every scenario input of a version %i file', (_, file) => {
    const result = parseExportJson(JSON.stringify(file));
    if (!result.ok) throw new Error(result.error);
    const { payload } = buildRestorePayload(result.envelope, {
      encrypt: (plain) => plain,
      newId: () => REQUEST_ID,
    });
    const restored = payload.scenarios as { payload: string }[];
    expect(restored.map((row) => JSON.parse(row.payload))).toEqual(
      scenarios.map((scenario) => scenario.payload)
    );
  });
});

describe('restoring Apple Pay taps', () => {
  it.each([
    ['an empty card', { card: '' }, ''],
    ['no card', {}, ''],
    ['a named card', { card: 'DBS Altitude' }, 'DBS Altitude'],
  ])('restores an exported tap with %s', (_name, card, readBack) => {
    const marker = { v: 1, at: '2026-01-06T12:00:00+08:00', sgd: true };
    const file = JSON.stringify(
      buildExportEnvelope(
        {
          ...data,
          expenses: [
            {
              ...data.expenses[1],
              // A file can lack the card, which the app's own type fills in.
              capture: { ...marker, ...card } as ExpenseCaptureMarker,
            },
          ],
        },
        '2026-12-01T00:00:00.000Z'
      )
    );
    const result = parseExportJson(file);
    if (!result.ok) throw new Error(result.error);

    const { payload } = buildRestorePayload(result.envelope, deps);
    const [row] = payload.expenses as { capture: string }[];
    const restored = row.capture.slice('enc('.length, -1);
    expect(expenseCaptureMarkerSchema.parse(JSON.parse(restored))).toEqual({
      ...marker,
      card: readBack,
    });
  });
});

describe('buildRestorePayload', () => {
  it('encrypts every sensitive field and keeps ownership out of the payload', () => {
    const { payload, counts } = buildRestorePayload(
      parsedEnvelope().envelope,
      deps
    );
    const text = JSON.stringify(payload);
    expect(text).not.toContain('user_id');
    expect(text).not.toContain('"Lunch"');
    expect(text).not.toContain('"DBS"');
    expect(text).toContain('"enc(Lunch)"');
    expect(counts.expenses).toBe(2);
    const expenses = payload.expenses as {
      kind: string | null;
      capture: string | null;
      splits: unknown[];
    }[];
    expect(expenses[0].kind).toBeNull();
    expect(expenses[0].splits).toHaveLength(1);
    expect(expenses[1].kind).toBe('enc(card_repayment)');
    expect(expenses[1].splits).toHaveLength(0);
    expect(expenses[0].capture).toBeNull();
    expect(expenses[1].capture).toBe(
      `enc(${JSON.stringify({ v: 1, card: 'DBS Altitude', at: '2026-01-06T12:00:00Z', sgd: true })})`
    );
  });

  it('restores the NSman setting with the profile', () => {
    const { payload } = buildRestorePayload(parsedEnvelope().envelope, deps);
    expect(payload.profile).toMatchObject({ is_nsman: true });
  });

  it('writes the legacy salary summary from the typed lines and keeps the trade market', () => {
    const { payload } = buildRestorePayload(parsedEnvelope().envelope, deps);
    const [month] = payload.salary as {
      salary: string;
      bonus: string;
      lines: unknown[];
    }[];
    expect(month.salary).toBe('enc(5000)');
    expect(month.bonus).toBe('enc(1000)');
    expect(month.lines.length).toBeGreaterThan(0);
    const [trade] = payload.trades as { ticker: string }[];
    expect(trade.ticker).toBe('enc(SG:D05)');
  });

  it('seals rulebooks and omits empty ones', () => {
    const { payload } = buildRestorePayload(parsedEnvelope().envelope, deps);
    expect(payload.merchant_rulebook).toMatchObject({
      payload: expect.stringContaining('enc('),
    });
    expect(payload).not.toHaveProperty('recurring_rulebook');
  });

  it('restores an old export that still carries recurring templates, ignoring them', () => {
    const file = oldFile(7, [v1Rule(1)]);
    const legacy = {
      ...file,
      data: {
        ...file.data,
        recurringTemplates: [
          {
            definition: { id: 'x', name: 'Rent' },
            archived: false,
            occurrences: [],
          },
        ],
      },
    };
    const result = parseExportJson(JSON.stringify(legacy));
    if (!result.ok) throw new Error(result.error);
    const { payload } = buildRestorePayload(result.envelope, deps);
    expect(payload).not.toHaveProperty('recurring_rulebook');
    expect(JSON.stringify(payload)).not.toContain('Rent');
  });
});

describe('restorePersonalData', () => {
  const input = () => buildExportEnvelope(data, '2026-12-01T00:00:00.000Z');

  it('restores through one RPC call', async () => {
    guard.rpc.mockResolvedValue({ error: null });
    const outcome = await restorePersonalData(input());
    expect(outcome.status).toBe('restored');
    expect(guard.rpc).toHaveBeenCalledOnce();
    expect(guard.rpc.mock.calls[0][0]).toBe('restore_personal_data');
    expect(JSON.stringify(guard.rpc.mock.calls[0][1])).not.toContain('Lunch');
  });

  it('restores an old export that still carries a card map section', async () => {
    guard.rpc.mockResolvedValue({ error: null });
    const legacy = {
      ...oldFile(7, [v1Rule(1)]),
      data: {
        ...oldFile(7, [v1Rule(1)]).data,
        cardMap: [
          {
            walletCard: 'DBS Altitude',
            bank: 'dbs',
            cardLabel: 'Altitude 1234',
          },
        ],
      },
    };
    const outcome = await restorePersonalData(legacy);
    expect(outcome).toEqual({
      status: 'restored',
      counts: expect.any(Object),
    });
    expect(guard.upsert).not.toHaveBeenCalled();
    expect(JSON.stringify(guard.rpc.mock.calls[0][1])).not.toContain(
      'Altitude 1234'
    );
  });

  it('refuses a non-empty vault', async () => {
    guard.rpc.mockResolvedValue({
      error: { code: '55000', message: 'vault not empty' },
    });
    expect(await restorePersonalData(input())).toEqual({
      status: 'not_empty',
    });
  });

  it('hides database detail on other failures', async () => {
    guard.rpc.mockResolvedValue({
      error: { code: '23505', message: 'duplicate key expense_records_pkey' },
    });
    const outcome = await restorePersonalData(input());
    expect(outcome).toEqual({ status: 'failed' });
    expect(JSON.stringify(outcome)).not.toContain('expense_records');
  });

  it('does not touch the database when the vault is locked', async () => {
    guard.locked = true;
    expect(await restorePersonalData(input())).toEqual({ status: 'locked' });
    expect(guard.rpc).not.toHaveBeenCalled();
  });

  it('rejects a payload that fails validation before any database call', async () => {
    expect(await restorePersonalData({ version: 6 })).toEqual({
      status: 'invalid',
    });
    expect(await restorePersonalData(undefined)).toEqual({
      status: 'invalid',
    });
    expect(guard.rpc).not.toHaveBeenCalled();
  });
});

describe('rulebook restore', () => {
  const manyNames: MerchantRule = {
    ...data.merchantRules[0],
    matchMode: 'name_start',
    matchTexts: ['kopi', 'toast box', 'ya kun'],
  };

  it('stores a version 8 file as a version 2 book, losing nothing', () => {
    const changes = {
      merchantRules: [manyNames],
      dismissedRuleTexts: ['soya bean'],
      builtInMerchants: false as const,
    };
    expect(restoredBook(version8(changes))).toEqual({
      schemaVersion: 2,
      requestId: REQUEST_ID,
      rules: changes.merchantRules,
      dismissed: changes.dismissedRuleTexts,
      builtInMerchants: false,
    });
  });

  it('keeps an absent opt-out absent and refuses a written true', () => {
    expect(
      restoredBook(version8({ merchantRules: [manyNames] }))
    ).not.toHaveProperty('builtInMerchants');
    const file = version8({});
    expect(
      parseExportJson(
        JSON.stringify({
          ...file,
          data: { ...file.data, builtInMerchants: true },
        })
      ).ok
    ).toBe(false);
  });

  it('creates a book for dismissals or the opt-out alone', () => {
    expect(
      restoredBook(version8({ dismissedRuleTexts: ['kopi'] }))
    ).toMatchObject({ schemaVersion: 2, rules: [], dismissed: ['kopi'] });
    expect(restoredBook(version8({ builtInMerchants: false }))).toMatchObject({
      rules: [],
      dismissed: [],
      builtInMerchants: false,
    });
    expect(restoredBook(version8({}))).toBeNull();
  });

  it.each([4, 5, 6, 7] as const)(
    'stores a version %i file as a version 2 book with dismissals moved',
    (version) => {
      const dismissedRow: MerchantRuleV1 = {
        ...v1Rule(2, 'kopi'),
        label: 'Dismissed: kopi',
        enabled: false,
        category: 'food_drink',
      };
      expect(restoredBook(oldFile(version, [v1Rule(1), dismissedRow]))).toEqual(
        {
          schemaVersion: 2,
          requestId: REQUEST_ID,
          rules: [upgradeRuleV1(v1Rule(1))],
          dismissed: ['kopi'],
        }
      );
      expect(restoredBook(oldFile(version, [dismissedRow]))).toMatchObject({
        rules: [],
        dismissed: ['kopi'],
      });
      expect(restoredBook(oldFile(version, []))).toBeNull();
    }
  );

  it('restores a version 1 book exported as version 8 with the same matching', () => {
    const before = [v1Rule(1, 'kopi'), v1Rule(2, 'kopi house')];
    const book = restoredBook(
      version8({ merchantRules: before.map(upgradeRuleV1) })
    ) as MerchantRulebookPayload;
    for (const name of ['KOPI HOUSE 12', 'the kopi stall', 'tea'])
      expect(matchMerchantRules(name, null, book.rules)).toEqual(
        matchMerchantRules(name, null, before.map(upgradeRuleV1))
      );
  });

  const rulesOf = (count: number) =>
    Array.from({ length: count }, (_, index) => v1Rule(index));

  it('holds old files to the 500 rules a book can save', () => {
    for (const version of [4, 5, 6, 7] as const) {
      const parse = (count: number) =>
        parseExportJson(JSON.stringify(oldFile(version, rulesOf(count))));
      expect(parse(500).ok).toBe(true);
      expect(parse(501).ok).toBe(false);
    }
  });

  it('writes a version 2 book from a version 8 file of any size', () => {
    for (const count of [1, 101, 500])
      expect(
        restoredBook(
          version8({ merchantRules: rulesOf(count).map(upgradeRuleV1) })
        )
      ).toMatchObject({ schemaVersion: 2 });
  });

  const wideRules = (count: number) =>
    Array.from({ length: count }, (_, index) => ({
      ...v1Rule(index, '\u5e97'.repeat(256)),
      label: '\u5e97'.repeat(256),
    }));

  it('refuses a book over its byte limit without writing', async () => {
    for (const file of [
      oldFile(7, wideRules(100)),
      version8({ merchantRules: wideRules(100).map(upgradeRuleV1) }),
    ]) {
      expect(await restorePersonalData(file)).toEqual({ status: 'failed' });
    }
    expect(guard.rpc).not.toHaveBeenCalled();
  });

  it('rejects an invalid version 8 file without writing', async () => {
    const file = version8({ merchantRules: [manyNames] });
    const outcome = await restorePersonalData({
      ...file,
      data: { ...file.data, dismissedRuleTexts: [''] },
    });
    expect(outcome).toEqual({ status: 'invalid' });
    expect(guard.rpc).not.toHaveBeenCalled();
  });

  it('fits the largest readable book inside the database limit', () => {
    const empty = {
      schemaVersion: 2,
      requestId: REQUEST_ID,
      rules: [],
      dismissed: [''],
    };
    const bytes = (value: unknown) =>
      new TextEncoder().encode(JSON.stringify(value)).length;
    const largest = {
      ...empty,
      dismissed: ['a'.repeat(MERCHANT_RULE_LIMITS.payloadBytes - bytes(empty))],
    };
    expect(bytes(largest)).toBe(147_000);
    const sealed = encryptPayload(JSON.stringify(largest), Buffer.alloc(32, 7));
    expect(sealed.length).toBeLessThanOrEqual(262_144);
  });
});

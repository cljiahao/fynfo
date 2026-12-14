import { restorePersonalData } from '@/features/profile/actions/restore-actions';
import { openBackup, sealBackup } from '@/features/profile/lib/backup-envelope';
import {
  buildExportEnvelope,
  type ExportData,
} from '@/features/profile/lib/export-data';
import { parseExportJson } from '@/features/profile/lib/export-validation';
import { buildRestorePayload } from '@/features/profile/lib/restore-payload';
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
      matchText: 'kopi',
      bank: null,
      displayName: 'Kopi',
      category: 'food_drink',
    },
  ],
  recurringTemplates: [],
  cardMap: [
    { walletCard: 'DBS Altitude', bank: 'dbs', cardLabel: 'Altitude 1234' },
  ],
};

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
  newId: () => `id-${++counter}`,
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
    expect(result.summary.version).toBe(7);
    expect(result.summary.counts).toMatchObject({
      snapshots: 1,
      expenses: 2,
      salary: 1,
      taxReliefs: 1,
      trades: 1,
      dividends: 1,
      scenarios: 1,
      merchantRules: 1,
      recurringTemplates: 0,
      cardMap: 1,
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

  it('seals the card map beside the RPC payload and omits an empty one', () => {
    const { payload, cardMapPayload } = buildRestorePayload(
      parsedEnvelope().envelope,
      deps
    );
    expect(cardMapPayload).toContain('enc(');
    expect(JSON.stringify(payload)).not.toContain('Altitude 1234');
    const empty = parseExportJson(
      JSON.stringify(
        buildExportEnvelope(
          { ...data, cardMap: [] },
          '2026-12-01T00:00:00.000Z'
        )
      )
    );
    if (!empty.ok) throw new Error(empty.error);
    expect(buildRestorePayload(empty.envelope, deps).cardMapPayload).toBeNull();
  });

  it('seals rulebooks and omits empty ones', () => {
    const { payload } = buildRestorePayload(parsedEnvelope().envelope, deps);
    expect(payload.merchant_rulebook).toMatchObject({
      payload: expect.stringContaining('enc('),
    });
    expect(payload.recurring_rulebook).toBeNull();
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

  it('writes the card map to its own table for the restoring user', async () => {
    guard.rpc.mockResolvedValue({ error: null });
    await restorePersonalData(input());
    expect(guard.upsert).toHaveBeenCalledOnce();
    const [table, row, options] = guard.upsert.mock.calls[0];
    expect(table).toBe('expense_card_map');
    expect(row).toMatchObject({ user_id: 'user-1' });
    expect(JSON.stringify(row)).not.toContain('Altitude 1234');
    expect(options).toEqual({ onConflict: 'user_id' });
  });

  it('reports a card map failure without failing the restore or leaking detail', async () => {
    guard.rpc.mockResolvedValue({ error: null });
    guard.upsert.mockResolvedValue({
      error: { code: '42501', message: 'row violates expense_card_map policy' },
    });
    const outcome = await restorePersonalData(input());
    expect(outcome).toMatchObject({ status: 'restored', cardMapFailed: true });
    expect(JSON.stringify(outcome)).not.toContain('expense_card_map');
  });

  it('skips the card map write when the restore itself fails', async () => {
    guard.rpc.mockResolvedValue({ error: { code: '23505', message: 'x' } });
    await restorePersonalData(input());
    expect(guard.upsert).not.toHaveBeenCalled();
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

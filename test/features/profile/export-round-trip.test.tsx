// @vitest-environment jsdom
import type {
  PlannerSettingsData,
  ScenarioRecord,
  SnapshotData,
} from '@/features/assets';
import type { scenarioInputsSchema } from '@/features/assets/schemas';
import type { DividendData, EquityTradeData } from '@/features/equity';
import type { ExpenseData } from '@/features/expenses';
import type { MerchantRule } from '@/features/merchant-rules';
import { useExportData } from '@/features/profile/hooks/use-export-data';
import type {
  ExportData,
  ExportEnvelope,
} from '@/features/profile/lib/export-data';
import { parseExportJson } from '@/features/profile/lib/export-validation';
import { buildRestorePayload } from '@/features/profile/lib/restore-payload';
import type { ProfileData } from '@/features/profile/types';
import type { IncomeLine, SalaryData } from '@/features/salary';
import { decryptPayload, encryptPayload } from '@/lib/crypto';
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { z } from 'zod';
import { makeFakeSupabase } from '../../helpers/fake-supabase';

const state = vi.hoisted(() => ({
  client: null as unknown,
  sealed: [] as unknown[],
}));
vi.mock('@/lib/action-guard', () => {
  const context = async () => ({
    userId: 'user-1',
    dek: Buffer.alloc(32, 7),
    supabase: state.client,
  });
  return { requireActionContext: context, requireDbContext: context };
});
vi.mock('@/lib/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('@/features/privacy', () => ({
  useAmountVisibility: () => ({
    canReveal: () => true,
    getHideEpoch: () => 0,
  }),
}));
// Captures the envelope the app would seal into the downloaded file.
vi.mock('@/features/profile/lib/backup-envelope', () => ({
  backupFileName: () => 'backup.fynfo',
  sealBackup: async (envelope: unknown) => {
    state.sealed.push(envelope);
    return '';
  },
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const DEK = Buffer.alloc(32, 7);
const seal = (plain: string) => encryptPayload(plain, DEK);
const AT = '2026-01-06T12:00:00.000Z';
const UUID = (n: number) =>
  `11111111-1111-4111-8111-${String(n).padStart(12, '0')}`;

type Row = Record<string, unknown>;
interface Database {
  users_profile: Row | null;
  planner_settings: Row | null;
  monthly_snapshots: Row[];
  asset_entries: Row[];
  expense_records: Row[];
  expense_splits: Row[];
  salary_records: Row[];
  salary_income_lines: Row[];
  tax_relief_entries: Row[];
  equity_trades: Row[];
  equity_dividends: Row[];
  personal_merchant_rulebooks: Row | null;
  scenarios: Row[];
}

function seedDatabase({ scenarios, ...tables }: Database) {
  state.client = makeFakeSupabase({
    selectDataByTable: tables,
    rpcData: { get_personal_planning_scenarios: scenarios },
  }).client;
}

/** Runs the real export: real read actions, real hook, real envelope. */
async function exportFrom(database: Database): Promise<ExportEnvelope> {
  seedDatabase(database);
  state.sealed = [];
  const { result, unmount } = renderHook(() => useExportData());
  await act(() => result.current.exportData('a passphrase'));
  unmount();
  expect(state.sealed).toHaveLength(1);
  return JSON.parse(JSON.stringify(state.sealed[0])) as ExportEnvelope;
}

function restoreRows(envelope: unknown) {
  const parsed = parseExportJson(JSON.stringify(envelope));
  if (!parsed.ok) throw new Error(parsed.error);
  let id = 900;
  return buildRestorePayload(parsed.envelope, {
    encrypt: seal,
    newId: () => UUID(id++),
  }).payload as {
    profile: Row | null;
    planner: Row | null;
    snapshots: (Row & { id: string; entries: Row[] })[];
    expenses: (Row & { id: string; splits: Row[] })[];
    salary: (Row & { lines: Row[] })[];
    tax_reliefs: Row[];
    trades: Row[];
    dividends: Row[];
    scenarios: Row[];
    merchant_rulebook: Row | null;
  };
}

/** The tables `restore_personal_data` fills from the payload. */
function restoredDatabase(envelope: unknown): Database {
  const rows = restoreRows(envelope);
  return {
    users_profile: rows.profile,
    planner_settings: rows.planner,
    monthly_snapshots: rows.snapshots.map(({ id, month }) => ({
      id,
      month,
      revision: '1',
    })),
    asset_entries: rows.snapshots.flatMap((snapshot) =>
      snapshot.entries.map((entry) => ({
        ...entry,
        snapshot_id: snapshot.id,
      }))
    ),
    expense_records: rows.expenses,
    expense_splits: rows.expenses.flatMap((expense) =>
      expense.splits.map((split) => ({ ...split, expense_id: expense.id }))
    ),
    salary_records: rows.salary,
    salary_income_lines: rows.salary.flatMap((month) =>
      month.lines.map((line) => ({ ...line, month: month.month }))
    ),
    tax_relief_entries: rows.tax_reliefs,
    equity_trades: rows.trades,
    equity_dividends: rows.dividends,
    personal_merchant_rulebooks: rows.merchant_rulebook && {
      ...rows.merchant_rulebook,
      revision: '1',
    },
    scenarios: rows.scenarios.map(({ slot: _, ...scenario }) => scenario),
  };
}

// Restore issues new ids for rows that nothing else refers to.
function withoutNewIds({ data }: ExportEnvelope) {
  const strip = <T extends { id?: string }>({ id: _, ...row }: T) => row;
  return {
    ...data,
    salary: data.salary.map((month) => ({
      ...month,
      // A line read from a month without stored lines gains its index as
      // position once the restore stores it.
      lines: (month.lines as (IncomeLine & { position?: number })[]).map(
        ({ position, ...line }, index) => ({
          ...strip(line),
          position: position ?? index,
        })
      ),
    })),
    trades: data.trades.map(strip),
    dividends: data.dividends.map(strip),
  };
}

const line = (id: string, values: Row) => ({
  id,
  month: '2026-01',
  ...values,
  label: seal(values.label as string),
  amount: seal(String(values.amount)),
});

const INPUTS = {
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
};
const FULL_INPUTS = {
  ...INPUTS,
  expenseBufferPct: 10,
  insurancePctInput: 3,
};
const scenarioPayload = {
  schemaVersion: 1,
  name: 'Base',
  model: 'allocation-flat-cpf-v1',
  currency: 'SGD',
  capturedAt: AT,
  inputs: INPUTS,
};
const scenarioRow = (payload: object) => ({
  id: UUID(1),
  creation_request_id: UUID(2),
  revision: '2',
  created_at: AT,
  updated_at: AT,
  payload: seal(JSON.stringify(payload)),
});

const rule = {
  id: UUID(3),
  label: 'Coffee',
  enabled: true,
  matchMode: 'phrase',
  matchTexts: ['kopi', 'toast box'],
  bank: 'dbs',
  displayName: 'Kopi',
  category: 'food_drink',
} satisfies Required<MerchantRule>;
const rulebookRow = (payload: object) => ({
  id: UUID(4),
  revision: '1',
  payload: seal(
    JSON.stringify({ schemaVersion: 2, requestId: UUID(5), ...payload })
  ),
});

/** Every optional and nullable field holds a value. */
const full: Database = {
  users_profile: {
    birth_year: 1990,
    is_nsman: true,
    residency_status: 'non_resident',
  },
  planner_settings: {
    emergency_months: 3,
    war_chest_months: 9,
    tithe_enabled: true,
    tithe_pct: 10,
    allowance_enabled: true,
    allowance_pct: 5,
    household_horizon_months: 36,
    expense_buffer_pct: 7,
    freedom_real_return_pct: 4,
    freedom_withdrawal_rate_pct: 3,
    freedom_target_year: 2045,
    insurance_pct: 8,
    dividend_spend_threshold_pct: 60,
    dividend_spend_share_pct: 40,
  },
  monthly_snapshots: [{ id: 's1', month: '2026-01', revision: '3' }],
  asset_entries: [
    {
      snapshot_id: 's1',
      category: 'pension',
      account: seal('OA'),
      amount: seal('1200.5'),
    },
  ],
  expense_records: [
    {
      id: 'e1',
      date: AT,
      type: 'food_drink',
      item: seal('Lunch'),
      info: seal('with team'),
      amount: seal('30'),
      split_type: 'shared',
      kind: null,
      capture: seal(
        JSON.stringify({ v: 1, card: 'Altitude', at: AT, sgd: false })
      ),
    },
    {
      id: 'e2',
      date: AT,
      type: 'other',
      item: seal('Card payment'),
      info: seal('note'),
      amount: seal('50'),
      split_type: 'self',
      kind: seal('card_repayment'),
      capture: null,
    },
  ],
  expense_splits: [
    { expense_id: 'e1', person: 'Sam', amount: seal('10'), settled: true },
  ],
  salary_records: [
    { month: '2026-01', salary: seal('5000'), bonus: seal('1000') },
  ],
  salary_income_lines: [
    line('l1', {
      type: 'salary',
      label: 'Acme',
      amount: 5000,
      position: 0,
    }),
    line('l2', {
      type: 'bonus',
      label: 'Annual',
      amount: 1000,
      position: 1,
    }),
    line('l3', {
      type: 'one_time',
      label: 'Referral',
      amount: 200,
      position: 2,
    }),
  ],
  tax_relief_entries: [{ year: 2026, relief_key: 'cpf', amount: seal('1000') }],
  equity_trades: [
    {
      id: 't1',
      date: AT,
      broker: 'moomoo',
      ticker: seal('SG:D05'),
      action: 'sell',
      shares: seal('10'),
      price: seal('30.5'),
      fees: seal('1'),
      is_cdp: true,
      is_po: true,
    },
  ],
  equity_dividends: [
    {
      id: 'd1',
      ticker: seal('D05'),
      amount: seal('4.5'),
      currency: 'USD',
      date: '2026-02-01',
    },
  ],
  personal_merchant_rulebooks: rulebookRow({
    rules: [rule],
    dismissed: ['grab'],
    builtInMerchants: false,
  }),
  scenarios: [
    scenarioRow({
      ...scenarioPayload,
      sourceSnapshotMonth: '2026-01',
      inputs: FULL_INPUTS,
    }),
  ],
};

const expectedLines: (Required<IncomeLine> & { position: number })[] = [
  {
    id: 'l1',
    type: 'salary',
    label: 'Acme',
    amount: 5000,
    position: 0,
  },
  {
    id: 'l2',
    type: 'bonus',
    label: 'Annual',
    amount: 1000,
    position: 1,
  },
  {
    id: 'l3',
    type: 'one_time',
    label: 'Referral',
    amount: 200,
    position: 2,
  },
];

// Annotated with `Required` so that a field added to a domain type fails the
// typecheck until this file, and therefore the review schema, covers it.
const expected: Required<ExportData> = {
  profile: {
    birthYear: 1990,
    isNsman: true,
    residencyStatus: 'non_resident',
  } satisfies Required<ProfileData>,
  snapshots: [
    {
      id: '2026-01',
      entries: [
        {
          category: 'pension',
          account: 'OA',
          amount: 1200.5,
        } satisfies Required<SnapshotData['entries'][number]>,
      ],
    } satisfies Required<SnapshotData>,
  ],
  expenses: [
    {
      id: 'e1',
      date: AT,
      type: 'food_drink',
      item: 'Lunch',
      info: 'with team',
      amount: 30,
      splitType: 'shared',
      splits: [
        { person: 'Sam', amount: 10, settled: true } satisfies Required<
          ExpenseData['splits'][number]
        >,
      ],
      capture: { v: 1, card: 'Altitude', at: AT, sgd: false },
    } satisfies Required<Omit<ExpenseData, 'kind'>>,
    {
      id: 'e2',
      date: AT,
      type: 'other',
      item: 'Card payment',
      info: 'note',
      amount: 50,
      splitType: 'self',
      splits: [],
      kind: 'card_repayment',
    } satisfies Required<Omit<ExpenseData, 'capture'>>,
  ],
  salary: [
    {
      id: '2026-01',
      lines: expectedLines,
      salary: 5000,
      bonus: 1000,
      recurring: 5000,
      oneTime: 200,
      total: 6200,
    } satisfies Required<SalaryData>,
  ],
  taxReliefs: [
    { year: 2026, reliefKey: 'cpf', amount: 1000 } satisfies Required<
      ExportData['taxReliefs'][number]
    >,
  ],
  trades: [
    {
      id: 't1',
      date: AT,
      broker: 'moomoo',
      ticker: 'D05',
      market: 'SG',
      action: 'sell',
      shares: 10,
      price: 30.5,
      fees: 1,
      isCdp: true,
      isPO: true,
    } satisfies Required<EquityTradeData>,
  ],
  dividends: [
    {
      id: 'd1',
      ticker: 'D05',
      amount: 4.5,
      currency: 'USD',
      date: '2026-02-01',
    } satisfies Required<DividendData>,
  ],
  plannerSettings: {
    emergencyMonths: 3,
    warChestMonths: 9,
    titheEnabled: true,
    tithePct: 10,
    allowanceEnabled: true,
    allowancePct: 5,
    householdHorizonMonths: 36,
    expenseBufferPct: 7,
    freedomRealReturnPct: 4,
    freedomWithdrawalRatePct: 3,
    freedomTargetYear: 2045,
    insurancePct: 8,
    dividendSpendThresholdPct: 60,
    dividendSpendSharePct: 40,
  } satisfies Required<PlannerSettingsData>,
  scenarios: [
    {
      id: UUID(1),
      creationRequestId: UUID(2),
      revision: '2',
      createdAt: AT,
      updatedAt: AT,
      payload: {
        schemaVersion: 1,
        name: 'Base',
        model: 'allocation-flat-cpf-v1',
        currency: 'SGD',
        capturedAt: AT,
        sourceSnapshotMonth: '2026-01',
        // The review schema does not accept the household inputs.
        inputs: FULL_INPUTS satisfies Required<
          Omit<
            z.infer<typeof scenarioInputsSchema>,
            'householdMonthlyDeduction' | 'householdReserve'
          >
        >,
      } satisfies Required<ScenarioRecord['payload']>,
    } satisfies Required<ScenarioRecord>,
  ],
  merchantRules: [rule],
  dismissedRuleTexts: ['grab'],
  builtInMerchants: false,
};

/** Every optional field is absent and every nullable one is null or empty. */
const sparse: Database = {
  users_profile: {
    birth_year: null,
    is_nsman: false,
    residency_status: 'resident',
  },
  planner_settings: {
    emergency_months: 0,
    war_chest_months: 0,
    tithe_enabled: false,
    tithe_pct: 0,
    allowance_enabled: false,
    allowance_pct: 0,
    household_horizon_months: null,
    expense_buffer_pct: null,
    freedom_real_return_pct: null,
    freedom_withdrawal_rate_pct: null,
    freedom_target_year: null,
    insurance_pct: null,
    dividend_spend_threshold_pct: null,
    dividend_spend_share_pct: null,
  },
  monthly_snapshots: [
    { id: 's1', month: '2026-01', revision: '0' },
    { id: 's2', month: '2026-02', revision: '0' },
  ],
  asset_entries: [
    {
      snapshot_id: 's1',
      category: 'savings',
      account: null,
      amount: seal('0'),
    },
  ],
  expense_records: [
    {
      id: 'e1',
      date: AT,
      type: 'other',
      item: null,
      info: null,
      amount: seal('1'),
      split_type: 'self',
      kind: null,
      capture: null,
    },
    {
      id: 'e2',
      date: AT,
      type: 'other',
      item: seal(''),
      info: seal(''),
      amount: seal('2'),
      split_type: 'self',
      kind: null,
      // A tap stored without a card.
      capture: seal(JSON.stringify({ v: 1, at: AT, sgd: true })),
    },
  ],
  expense_splits: [],
  // Months saved before income lines: one with nothing earned, one with only a
  // bonus, one with only a salary and no bonus column.
  salary_records: [
    { month: '2025-01', salary: seal('0'), bonus: seal('0') },
    { month: '2025-02', salary: seal('0'), bonus: seal('300') },
    { month: '2025-03', salary: seal('4000'), bonus: null },
  ],
  salary_income_lines: [],
  tax_relief_entries: [],
  equity_trades: [
    {
      id: 't1',
      date: AT,
      broker: 'moomoo',
      ticker: seal('D05'),
      action: 'buy',
      shares: seal('1'),
      price: seal('1'),
      fees: null,
      is_cdp: null,
      is_po: null,
    },
  ],
  equity_dividends: [],
  personal_merchant_rulebooks: rulebookRow({
    rules: [{ ...rule, bank: null, displayName: null }],
    dismissed: [],
  }),
  scenarios: [scenarioRow(scenarioPayload)],
};

/** A vault with no rows at all. */
const empty: Database = {
  users_profile: null,
  planner_settings: null,
  monthly_snapshots: [],
  asset_entries: [],
  expense_records: [],
  expense_splits: [],
  salary_records: [],
  salary_income_lines: [],
  tax_relief_entries: [],
  equity_trades: [],
  equity_dividends: [],
  personal_merchant_rulebooks: null,
  scenarios: [],
};

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => 'blob:backup');
  URL.revokeObjectURL = vi.fn();
  HTMLAnchorElement.prototype.click = vi.fn();
});

describe('export round-trips through restore', () => {
  it('writes every field of every domain', async () => {
    const exported = await exportFrom(full);
    expect(exported.data).toStrictEqual(expected);
  });

  it.each([
    ['every field present', full],
    ['every optional field absent', sparse],
    ['nothing stored', empty],
  ])('restores an export with %s unchanged', async (_, database) => {
    const exported = await exportFrom(database);
    const restored = await exportFrom(restoredDatabase(exported));
    expect(withoutNewIds(restored)).toStrictEqual(withoutNewIds(exported));
  });
});

describe('salary lines', () => {
  const month = (lines: unknown[]) => ({
    version: 8,
    app: 'fynfo',
    exportedAt: AT,
    data: {
      profile: null,
      snapshots: [],
      expenses: [],
      salary: [{ id: '2026-01', salary: 10, bonus: 0, lines }],
      taxReliefs: [],
      trades: [],
      dividends: [],
      plannerSettings: null,
      scenarios: [],
      merchantRules: [],
      dismissedRuleTexts: [],
    },
  });
  const a = { id: 'a', type: 'salary', label: 'A', amount: 10 };

  it.each([
    ['no positions', [undefined, undefined, undefined], 'abc'],
    ['repeated positions', [1, 1, 1], 'abc'],
    ['some positions', [1, undefined, 0], 'cab'],
    ['positions out of order', [2, 0, 1], 'bca'],
    ['gaps', [7, 2, 40], 'bac'],
    ['a position past the column range', [2147483648, 0, 1], 'bca'],
  ])('numbers lines with %s in their read order', (_, positions, order) => {
    const lines = positions.map((position, index) => ({
      id: 'abc'[index],
      type: 'one_time',
      label: 'abc'[index],
      amount: 1,
      position,
    }));
    const [restored] = restoreRows(month(lines)).salary;
    expect(
      restored.lines.map((row) => decryptPayload(row.label as string, DEK))
    ).toEqual([...order]);
    expect(restored.lines.map((row) => row.position)).toEqual([0, 1, 2]);
  });

  it.each([
    ['a zero amount', { ...a, amount: 0 }],
    ['a negative position', { ...a, position: -1 }],
    ['a fractional position', { ...a, position: 0.5 }],
    ['an unknown field', { ...a, extra: 1 }],
  ])('still rejects a line with %s', (_, bad) => {
    expect(parseExportJson(JSON.stringify(month([bad]))).ok).toBe(false);
  });
});

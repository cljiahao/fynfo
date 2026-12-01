import { getExpensesInRange } from '@/features/expenses/actions/expense-actions';
import {
  insertImportedExpense,
  insertImportedExpenses,
} from '@/features/expenses/actions/import-expense-actions';
import { IMPORT_SERVER_STEP_TIMEOUT_MS } from '@/features/expenses/constants';
import {
  importedExpenseSchema,
  importedExpenseValues,
  type ImportedExpenseInput,
} from '@/features/expenses/lib/import-expense';
import { decryptPayload, encryptPayload } from '@/lib/crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeFakeSupabase } from '../../helpers/fake-supabase';

const key = Buffer.alloc(32, 7);
const mocks = vi.hoisted(() => ({ context: vi.fn(), limit: vi.fn() }));
vi.mock('@/lib/action-guard', () => ({ requireActionContext: mocks.context }));
vi.mock('@/integrations/services/security-rpc', () => ({
  consumeRateLimit: mocks.limit,
}));
const input: ImportedExpenseInput = {
  id: 'a3610806-7c64-4a2a-9a3d-1842d82c993d',
  date: '2026-10-01',
  type: 'groceries',
  description: 'Invented Market',
  cents: 1230,
  bank: 'uob',
  period: { from: '2026-10-01', to: '2026-10-31' },
  suggestedClassification: 'expense',
  classification: 'expense',
  source: [{ page: 1, line: 3, text: '01 OCT ORIGINAL MARKET SGD 12.30' }],
};
beforeEach(() => {
  vi.clearAllMocks();
  mocks.limit.mockResolvedValue(true);
});
function setup(options: Parameters<typeof makeFakeSupabase>[0] = {}) {
  const fake = makeFakeSupabase(options);
  mocks.context.mockResolvedValue({
    userId: 'synthetic-owner',
    dek: key,
    supabase: fake.client,
  });
  return fake;
}
async function savedRows(changes: Record<string, unknown> = {}) {
  const value = importedExpenseValues(input);
  return {
    expense_records: [
      {
        id: value.id,
        date: `${value.date}T00:00:00.000Z`,
        type: value.type,
        item: await encryptPayload(value.item, key),
        info: await encryptPayload(value.info, key),
        amount: await encryptPayload(String(value.amount), key),
        split_type: 'self',
        ...changes,
      },
    ],
    expense_splits: [],
  };
}
describe('insert-only import boundary', () => {
  it.each([
    '01 OCT REFUND SGD 12.30',
    '01 OCT MARKET SGD 12.30 CR',
    '01 OCT MARKET SGD -12.30',
    '01 OCT MARKET SGD (12.30)',
    '01 OCT TOTAL BALANCE SGD 12.30',
  ])('rejects positive override of source restriction: %s', async (text) => {
    const fake = setup();
    expect(
      (
        await insertImportedExpense({
          ...input,
          source: [{ page: 1, line: 3, text }],
        })
      ).status
    ).toBe('not_saved');
    expect(fake.calls.insert).toEqual([]);
  });
  it('encrypts fields after the owner/vault gate and never upserts, updates or writes splits', async () => {
    const fake = setup();
    expect(await insertImportedExpense(input)).toEqual({
      id: input.id,
      status: 'confirmed',
    });
    const row = fake.calls.insert[0] as Record<string, string>;
    expect(row.user_id).toBe('synthetic-owner');
    expect(row.split_type).toBe('self');
    expect(await decryptPayload(row.item, key)).toBe(input.description);
    expect(await decryptPayload(row.info, key)).toBe('');
    expect(await decryptPayload(row.amount, key)).toBe('12.3');
    expect(fake.calls.from).toEqual(['expense_records']);
    expect(fake.calls.upsert).toEqual([]);
    expect(fake.calls.rpc).toEqual([]);
    expect(fake.calls.update).toEqual([]);
  });
  it.each([
    { ...input, cents: 0 },
    { ...input, cents: 12.3 },
    { ...input, cents: Infinity },
    { ...input, cents: 1_000_000_000_001 },
    { ...input, date: '2026-02-30' },
    { ...input, date: '2026-11-01' },
    { ...input, classification: 'refund' },
    { ...input, description: ' ' },
    { ...input, description: 'x'.repeat(4097) },
    { ...input, user_id: 'other' },
    { ...input, source: [] },
    { ...input, source: [{ page: 101, line: 1, text: 'x' }] },
    {
      ...input,
      source: Array.from({ length: 33 }, () => ({
        page: 1,
        line: 1,
        text: 'x',
      })),
    },
    {
      ...input,
      source: Array.from({ length: 5 }, () => ({
        page: 1,
        line: 1,
        text: '界'.repeat(4096),
      })),
    },
    { ...input, period: { from: '2026-10-31', to: '2026-10-01' } },
  ])(
    'rejects invalid/unsupported envelope without DB access',
    async (invalid) => {
      const fake = setup();
      expect(importedExpenseSchema.safeParse(invalid).success).toBe(false);
      expect((await insertImportedExpense(invalid)).status).toBe('not_saved');
      expect(mocks.context).not.toHaveBeenCalled();
      expect(fake.calls.from).toEqual([]);
    }
  );
  it('confirms exact same-ID conflict only from decrypted authoritative owned reads', async () => {
    const fake = setup({
      insertError: { code: '23505', message: 'private DB text' },
      selectDataByTable: await savedRows(),
    });
    expect(await insertImportedExpense(input)).toEqual({
      id: input.id,
      status: 'confirmed',
    });
    expect(
      fake.calls.queries.find((query) => query.operation === 'read')?.eq
    ).toContainEqual({ column: 'user_id', value: 'synthetic-owner' });
    expect(fake.calls.insert).toHaveLength(1);
    expect(fake.calls.update).toEqual([]);
  });
  it('reports conflict when a same-ID retry differs only by kind', async () => {
    setup({
      insertError: { code: '23505', message: 'conflict' },
      selectDataByTable: await savedRows({
        kind: await encryptPayload('transfer', key),
      }),
    });
    expect((await insertImportedExpense(input)).status).toBe('conflict');
  });
  it('freezes a changed same-ID record without overwrite', async () => {
    const fake = setup({
      insertError: { code: '23505', message: 'conflict' },
      selectDataByTable: await savedRows({
        item: await encryptPayload('Changed elsewhere', key),
      }),
    });
    expect((await insertImportedExpense(input)).status).toBe('conflict');
    expect(fake.calls.update).toEqual([]);
    expect(fake.calls.rpc).toEqual([]);
  });
  it('keeps missing, failed, malformed and undecryptable authoritative reads unconfirmed', async () => {
    for (const options of [
      { selectDataByTable: { expense_records: [], expense_splits: [] } },
      { selectError: { message: 'secret read error' } },
      { selectDataByTable: await savedRows({ item: 'bad ciphertext' }) },
    ]) {
      setup({
        insertError: { code: '23505', message: 'secret conflict' },
        ...options,
      });
      expect((await insertImportedExpense(input)).status).toBe('unconfirmed');
    }
  });
  it.each(['23502', '23503', '23514', '42501'])(
    'classifies definite transaction rejection %s without leaking detail',
    async (code) => {
      setup({ insertError: { code, message: 'sensitive DB details' } });
      expect(await insertImportedExpense(input)).toEqual({
        id: input.id,
        status: 'not_saved',
      });
    }
  );
  it.each(['57014', 'PGRST000', undefined])(
    'leaves uncertain errors unconfirmed',
    async (code) => {
      setup({ insertError: { code, message: 'sensitive DB details' } });
      expect(await insertImportedExpense(input)).toEqual({
        id: input.id,
        status: 'unconfirmed',
      });
    }
  );
  it('an unavailable vault prevents any insert', async () => {
    const fake = setup();
    mocks.context.mockRejectedValue(new Error('vault unavailable'));
    expect((await insertImportedExpense(input)).status).toBe('not_saved');
    expect(fake.calls.insert).toEqual([]);
  });
  it('a thrown transport after dispatch is unconfirmed', async () => {
    setup();
    mocks.context.mockResolvedValue({
      userId: 'synthetic',
      dek: key,
      supabase: {
        from: () => ({
          insert: () => {
            throw new Error('lost transport');
          },
        }),
      },
    });
    expect((await insertImportedExpense(input)).status).toBe('unconfirmed');
  });
});

describe('grouped insert-only import', () => {
  const second = { ...input, id: '6712c00e-90cd-44f7-9d55-4dd4e55044b3' };
  it('authenticates once and encrypts multiple purchases in one insert', async () => {
    const fake = setup();
    expect(await insertImportedExpenses([input, second])).toEqual([
      { id: input.id, status: 'confirmed' },
      { id: second.id, status: 'confirmed' },
    ]);
    expect(mocks.context).toHaveBeenCalledTimes(1);
    expect(fake.calls.insert).toHaveLength(1);
    const records = fake.calls.insert[0] as Record<string, string>[];
    expect(records).toHaveLength(2);
    for (const record of records) {
      expect(record.user_id).toBe('synthetic-owner');
      expect(decryptPayload(record.item, key)).toBe(input.description);
      expect(decryptPayload(record.amount, key)).toBe('12.3');
    }
    expect(fake.calls.upsert).toHaveLength(0);
    expect(fake.calls.update).toHaveLength(0);
  });
  it.each(
    [[input, input], Array(21).fill(input), [{ ...input, cents: -1 }], []].map(
      (rows) => [rows]
    )
  )('rejects malformed or oversized groups before auth %#', async (rows) => {
    const fake = setup();
    expect(await insertImportedExpenses(rows)).toEqual([]);
    expect(mocks.context).not.toHaveBeenCalled();
    expect(fake.calls.insert).toHaveLength(0);
  });
  it('reconciles identical IDs after atomic rejection, leaving absent rows safely retryable', async () => {
    const fake = setup({
      insertError: { code: '23505', message: 'private' },
      selectDataByTable: await savedRows(),
    });
    expect(await insertImportedExpenses([input, second])).toEqual([
      { id: input.id, status: 'confirmed' },
      { id: second.id, status: 'not_saved' },
    ]);
    expect(fake.calls.insert).toHaveLength(1);
    expect(fake.calls.update).toHaveLength(0);
  });
  it('never overwrites a changed retained ID', async () => {
    setup({
      insertError: { code: '23505', message: 'private' },
      selectDataByTable: await savedRows({
        item: encryptPayload('Changed', key),
      }),
    });
    expect(await insertImportedExpenses([input])).toEqual([
      { id: input.id, status: 'conflict' },
    ]);
  });
  it.each(['23502', '23503', '23514', '42501'])(
    'reports definite rejection %s without DB detail',
    async (code) => {
      setup({ insertError: { code, message: 'private' } });
      expect(await insertImportedExpenses([input])).toEqual([
        { id: input.id, status: 'not_saved', reason: 'rejected' },
      ]);
    }
  );
  it.each(['57014', 'PGRST000'])('keeps %s unconfirmed', async (code) => {
    setup({ insertError: { code, message: 'private' } });
    expect(await insertImportedExpenses([input])).toEqual([
      { id: input.id, status: 'unconfirmed' },
    ]);
  });
  it('returns a fixed access hint without dispatching if the vault is unavailable', async () => {
    const fake = setup();
    mocks.context.mockRejectedValue(new Error('private'));
    expect(await insertImportedExpenses([input])).toEqual([
      { id: input.id, status: 'not_saved', reason: 'access' },
    ]);
    expect(fake.calls.insert).toHaveLength(0);
  });
});

afterEach(() => vi.useRealTimers());
it('releases an unavailable auth request without ever dispatching after a late auth response', async () => {
  vi.useFakeTimers();
  const fake = setup();
  let finish!: (context: unknown) => void;
  mocks.context.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      })
  );
  const result = insertImportedExpenses([input]);
  await vi.advanceTimersByTimeAsync(8_000);
  expect(await result).toEqual([
    { id: input.id, status: 'not_saved', reason: 'access' },
  ]);
  finish({ userId: 'synthetic-owner', dek: key, supabase: fake.client });
  await Promise.resolve();
  expect(fake.calls.insert).toHaveLength(0);
});
it('releases a hung insert as unconfirmed, never definite rejection', async () => {
  vi.useFakeTimers();
  mocks.context.mockResolvedValue({
    userId: 'synthetic-owner',
    dek: key,
    supabase: { from: () => ({ insert: () => new Promise(() => {}) }) },
  });
  const result = insertImportedExpenses([input]);
  await vi.advanceTimersByTimeAsync(8_000);
  expect(await result).toEqual([{ id: input.id, status: 'unconfirmed' }]);
});

it('bounds hung expense-history reads on the server so later reads can proceed', async () => {
  vi.useFakeTimers();
  const { getExpenses } =
    await import('@/features/expenses/actions/expense-actions');
  const builder = {
    select() {
      return this;
    },
    eq() {
      return this;
    },
    order() {
      return this;
    },
    range() {
      return new Promise(() => {});
    },
  };
  mocks.context.mockResolvedValue({
    userId: 'synthetic-owner',
    dek: key,
    supabase: { from: () => builder },
  });
  const result = expect(getExpenses()).rejects.toThrow('Request timed out');
  await vi.advanceTimersByTimeAsync(15_000);
  await result;
  setup({ selectData: [] });
  expect(await getExpenses()).toEqual([]);
});

describe('import splits', () => {
  const shared = {
    ...input,
    splits: [
      { person: ' Alex ', amount: 4.1, settled: false },
      { person: 'Sam', amount: 4.1, settled: true },
    ],
  };
  it('saves records with splits through the insert-only RPC', async () => {
    const fake = setup();
    expect(await insertImportedExpenses([shared])).toEqual([
      { id: input.id, status: 'confirmed' },
    ]);
    expect(fake.calls.insert).toHaveLength(0);
    expect(fake.calls.rpc).toHaveLength(1);
    const { name, args } = fake.calls.rpc[0] as {
      name: string;
      args: {
        p_records: Record<string, string>[];
        p_splits: Record<string, string | boolean>[];
      };
    };
    expect(name).toBe('insert_imported_expenses');
    expect(args.p_records[0]).not.toHaveProperty('user_id');
    expect(args.p_records[0].split_type).toBe('shared');
    expect(
      args.p_splits.map((split) => [
        split.expense_id,
        split.person,
        decryptPayload(split.amount as string, key),
        split.settled,
      ])
    ).toEqual([
      [input.id, 'Alex', '4.1', false],
      [input.id, 'Sam', '4.1', true],
    ]);
  });
  it('keeps the plain insert for groups without splits', async () => {
    const fake = setup();
    await insertImportedExpenses([input]);
    expect(fake.calls.rpc).toHaveLength(0);
    expect(fake.calls.insert).toHaveLength(1);
  });
  it('treats a missing RPC as not saved', async () => {
    setup({
      rpcError: {
        insert_imported_expenses: { code: 'PGRST202', message: 'private' },
      },
    });
    expect(await insertImportedExpenses([shared])).toEqual([
      { id: input.id, status: 'not_saved', reason: 'rejected' },
    ]);
  });
  it('rejects splits that exceed the amount or repeat a person', () => {
    expect(
      importedExpenseSchema.safeParse({
        ...input,
        splits: [{ person: 'Alex', amount: 12.31, settled: false }],
      }).success
    ).toBe(false);
    expect(
      importedExpenseSchema.safeParse({
        ...input,
        splits: [
          { person: 'Alex', amount: 1, settled: false },
          { person: 'Alex ', amount: 1, settled: false },
        ],
      }).success
    ).toBe(false);
  });
  it('confirms a saved shared row whatever order its splits come back in', async () => {
    const value = importedExpenseValues(shared);
    setup({
      insertError: null,
      rpcError: {
        insert_imported_expenses: { code: '23505', message: 'private' },
      },
      selectDataByTable: {
        expense_records: [
          {
            id: value.id,
            date: `${value.date}T00:00:00.000Z`,
            type: value.type,
            item: encryptPayload(value.item, key),
            info: encryptPayload(value.info, key),
            amount: encryptPayload(String(value.amount), key),
            split_type: 'shared',
          },
        ],
        expense_splits: [...value.splits].reverse().map((split) => ({
          expense_id: value.id,
          person: split.person,
          amount: encryptPayload(String(split.amount), key),
          settled: split.settled,
        })),
      },
    });
    expect(await insertImportedExpenses([shared])).toEqual([
      { id: input.id, status: 'confirmed' },
    ]);
  });
});

describe('ranged expense read', () => {
  it('bounds records by calendar date and reads splits only for shared ids', async () => {
    const fake = setup({
      selectDataByTable: {
        ...(await savedRows({ split_type: 'shared' })),
        expense_splits: [
          {
            expense_id: input.id,
            person: 'Alex',
            amount: encryptPayload('2', key),
            settled: false,
          },
        ],
      },
    });
    const rows = await getExpensesInRange('2026-10-01', '2026-10-31');
    expect(rows).toHaveLength(1);
    expect(rows[0].splits).toEqual([
      { person: 'Alex', amount: 2, settled: false },
    ]);
    const records = fake.calls.queries.find(
      (query) => query.table === 'expense_records'
    );
    expect(records?.bounds).toEqual([
      { op: 'gte', column: 'date', value: '2026-10-01T00:00:00.000Z' },
      { op: 'lte', column: 'date', value: '2026-10-31T23:59:59.999Z' },
    ]);
    const splits = fake.calls.queries.find(
      (query) => query.table === 'expense_splits'
    );
    expect(splits?.in).toEqual([{ column: 'expense_id', values: [input.id] }]);
  });
  it('rejects an inverted or malformed range', async () => {
    setup();
    await expect(
      getExpensesInRange('2026-10-31', '2026-10-01')
    ).rejects.toThrow();
    await expect(
      getExpensesInRange('not-a-date', '2026-10-01')
    ).rejects.toThrow();
  });
});
describe('statement import rate limit', () => {
  it('consumes 30 calls per 60 seconds keyed by user after the vault context', async () => {
    setup();
    await insertImportedExpenses([input]);
    expect(mocks.limit).toHaveBeenCalledExactlyOnceWith(
      'statement_import:synthetic-owner',
      30,
      60
    );
    expect(mocks.context.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.limit.mock.invocationCallOrder[0]
    );
  });
  it('returns retryable not_saved rows over the limit and performs no insert', async () => {
    const fake = setup();
    mocks.limit.mockResolvedValue(false);
    expect(await insertImportedExpenses([input])).toEqual([
      { id: input.id, status: 'not_saved', reason: 'rate_limited' },
    ]);
    expect(fake.calls.from).toEqual([]);
    expect(fake.calls.rpc).toEqual([]);
  });
  it.each([
    [
      'errors',
      () =>
        mocks.limit.mockRejectedValue(new Error('relation consume_rate_limit')),
    ],
    ['never answers', () => mocks.limit.mockReturnValue(new Promise(() => {}))],
  ])(
    'fails closed as unavailable when the limiter %s',
    async (_name, arrange) => {
      vi.useFakeTimers();
      const fake = setup();
      arrange();
      const pending = insertImportedExpenses([input]);
      await vi.advanceTimersByTimeAsync(IMPORT_SERVER_STEP_TIMEOUT_MS + 1);
      const result = await pending;
      vi.useRealTimers();
      expect(result).toEqual([
        { id: input.id, status: 'not_saved', reason: 'unavailable' },
      ]);
      expect(JSON.stringify(result)).not.toContain('relation');
      expect(fake.calls.from).toEqual([]);
      expect(fake.calls.rpc).toEqual([]);
    }
  );
  it('does not consume the limiter for invalid input or a locked vault', async () => {
    expect(await insertImportedExpenses([])).toEqual([]);
    mocks.context.mockRejectedValue(new Error('Vault is locked'));
    await insertImportedExpenses([input]);
    expect(mocks.limit).not.toHaveBeenCalled();
  });
});

describe('import kind save contract', () => {
  const transfer = {
    ...input,
    suggestedClassification: 'transfer' as const,
    classification: 'transfer' as const,
    source: [{ page: 1, line: 3, text: '01 OCT FAST PAYMENT SGD 12.30 CR' }],
  };
  it('encrypts a non-expense kind and omits kind for plain expenses', async () => {
    const fake = setup();
    await insertImportedExpense(transfer);
    const row = fake.calls.insert[0] as Record<string, string>;
    expect(row.kind).not.toBe('transfer');
    expect(await decryptPayload(row.kind, key)).toBe('transfer');
    expect(row.split_type).toBe('self');
    const plain = setup();
    await insertImportedExpense(input);
    expect(plain.calls.insert[0]).not.toHaveProperty('kind');
  });
  it('saves a refund only with credit evidence', () => {
    const refund = { ...input, classification: 'refund' as const };
    expect(importedExpenseSchema.safeParse(refund).success).toBe(false);
    expect(
      importedExpenseSchema.safeParse({
        ...refund,
        source: [{ page: 1, line: 3, text: '01 OCT MARKET REFUND SGD 12.30' }],
      }).success
    ).toBe(true);
  });
  it('accepts either direction for transfers and repayments but never splits', () => {
    expect(importedExpenseSchema.safeParse(transfer).success).toBe(true);
    expect(
      importedExpenseSchema.safeParse({
        ...transfer,
        classification: 'card_repayment',
        source: [{ page: 1, line: 3, text: '01 OCT PAYMENT SGD -12.30' }],
      }).success
    ).toBe(true);
    expect(
      importedExpenseSchema.safeParse({
        ...transfer,
        splits: [{ person: 'Sam', amount: 5, settled: false }],
      }).success
    ).toBe(false);
  });
  it('rejects other credits and unknown rows', () => {
    for (const classification of ['other_credit', 'unknown'])
      expect(
        importedExpenseSchema.safeParse({ ...input, classification }).success
      ).toBe(false);
  });
  it('writes kind through the grouped insert too', async () => {
    const fake = setup();
    await insertImportedExpenses([transfer]);
    const rows = fake.calls.insert[0] as Array<Record<string, string>>;
    expect(await decryptPayload(rows[0].kind, key)).toBe('transfer');
  });
});

import type { ExpenseData } from '@/features/expenses/types';
import * as fieldCrypto from '@/lib/crypto';
import { decryptPayload, encryptPayload } from '@/lib/crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  makeFakeSupabase,
  type FakeSupabaseOptions,
} from '../../helpers/fake-supabase';

const USER_ID = 'user-1';
const logged = vi.hoisted(() => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
}));

vi.mock('@/lib/logger', () => ({ logger: logged }));
const DEK = Buffer.alloc(32, 3);

let supabase: ReturnType<typeof makeFakeSupabase>['client'];

vi.mock('@/lib/action-guard', () => ({
  requireActionContext: async () => ({ userId: USER_ID, dek: DEK, supabase }),
  requireDbContext: async () => ({ userId: USER_ID, supabase }),
}));

function setSupabase(opts: FakeSupabaseOptions = {}) {
  const fake = makeFakeSupabase(opts);
  supabase = fake.client;
  return fake;
}

const validExpense: ExpenseData = {
  id: 'exp1',
  date: '2026-06-01',
  type: 'food_drink',
  item: 'Dinner',
  info: 'team',
  amount: 40,
  splitType: 'shared',
  splits: [{ person: 'Alice', amount: 20, settled: false }],
};

beforeEach(() => {
  vi.restoreAllMocks();
  setSupabase();
});

describe('expense-actions — getExpenses', () => {
  it('returns no expenses for null data and defaults missing optional fields and splits', async () => {
    const { getExpenses } =
      await import('@/features/expenses/actions/expense-actions');
    setSupabase({ selectData: null });
    expect(await getExpenses()).toEqual([]);
    setSupabase({
      selectDataByTable: {
        expense_records: [
          {
            id: 'minimal',
            date: '2026-10-08',
            type: 'shopping',
            item: null,
            info: null,
            amount: await encryptPayload('12', DEK),
            split_type: 'self',
          },
        ],
        expense_splits: [],
      },
    });
    expect(await getExpenses()).toEqual([
      {
        id: 'minimal',
        date: '2026-10-08',
        type: 'shopping',
        item: '',
        info: '',
        amount: 12,
        splitType: 'self',
        splits: [],
      },
    ]);
  });
  it('decrypts records and their splits', async () => {
    const rows = [
      {
        id: 'exp1',
        date: '2026-06-01',
        type: 'food_drink',
        item: await encryptPayload('Dinner', DEK),
        info: await encryptPayload('team', DEK),
        amount: await encryptPayload('40', DEK),
        split_type: 'shared',
      },
    ];
    setSupabase({
      selectDataByTable: {
        expense_records: rows,
        expense_splits: [
          {
            expense_id: 'exp1',
            person: 'Alice',
            amount: await encryptPayload('20', DEK),
            settled: false,
          },
        ],
      },
    });

    const { getExpenses } =
      await import('@/features/expenses/actions/expense-actions');
    const result = await getExpenses();

    expect(result).toEqual([
      {
        id: 'exp1',
        date: '2026-06-01',
        type: 'food_drink',
        item: 'Dinner',
        info: 'team',
        amount: 40,
        splitType: 'shared',
        splits: [{ person: 'Alice', amount: 20, settled: false }],
      },
    ]);
  });

  it('logs one timing event with numeric durations and counts only', async () => {
    setSupabase({
      selectDataByTable: {
        expense_records: [
          {
            id: 'exp1',
            date: '2026-06-01',
            type: 'food_drink',
            item: await encryptPayload('SecretDinner', DEK),
            info: await encryptPayload('SecretInfo', DEK),
            amount: await encryptPayload('4242', DEK),
            split_type: 'shared',
          },
        ],
        expense_splits: [
          {
            expense_id: 'exp1',
            person: 'Alice',
            amount: await encryptPayload('2121', DEK),
            settled: false,
          },
        ],
      },
    });
    logged.info.mockClear();
    const { getExpenses } =
      await import('@/features/expenses/actions/expense-actions');
    const result = await getExpenses();

    expect(result[0]).toMatchObject({ item: 'SecretDinner', amount: 4242 });
    expect(logged.info).toHaveBeenCalledTimes(1);
    const [fields] = logged.info.mock.calls[0];
    expect(fields).toMatchObject({
      event: 'expenses.read.timing',
      ranged: false,
      recordRows: 1,
      recordPages: 1,
      splitRows: 1,
      splitPages: 1,
    });
    for (const key of [
      'contextMs',
      'recordsMs',
      'splitsMs',
      'decryptMs',
      'totalMs',
    ]) {
      expect(typeof fields[key]).toBe('number');
    }
    const serialized = JSON.stringify(logged.info.mock.calls);
    for (const secret of [
      'SecretDinner',
      'SecretInfo',
      '4242',
      '2121',
      'Alice',
    ])
      expect(serialized).not.toContain(secret);
  });

  it('still logs timing when the read fails', async () => {
    setSupabase({ selectError: { message: 'boom' } });
    logged.info.mockClear();
    const { getExpenses } =
      await import('@/features/expenses/actions/expense-actions');
    await expect(getExpenses()).rejects.toThrow('expense read failed');
    expect(logged.info).toHaveBeenCalledTimes(1);
    expect(logged.info.mock.calls[0][0]).toMatchObject({
      event: 'expenses.read.timing',
      ranged: false,
    });
  });

  it('throws an opaque AppError on a DB error (no DB text leaked)', async () => {
    setSupabase({ selectError: { message: 'relation "x" missing' } });
    const { getExpenses } =
      await import('@/features/expenses/actions/expense-actions');
    await expect(getExpenses()).rejects.toThrow('expense read failed');
  });
});

describe('expense-actions — upsertExpense', () => {
  it('rejects combined shares above the bill before any database call', async () => {
    const fake = setSupabase();
    const { upsertExpense } =
      await import('@/features/expenses/actions/expense-actions');
    await expect(
      upsertExpense({
        ...validExpense,
        amount: 10.01,
        splits: [
          { person: 'Alex', amount: 5.01, settled: true },
          { person: 'Sam', amount: 5.01, settled: false },
        ],
      })
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    expect(fake.calls.from).toHaveLength(0);
  });
  it('prepares all ciphertext before any database access', async () => {
    const fake = setSupabase();
    const encrypt = fieldCrypto.encryptPayload;
    vi.spyOn(fieldCrypto, 'encryptPayload').mockImplementation((text, key) => {
      if (text === '20') throw new Error('child encryption failed');
      return encrypt(text, key);
    });
    const { upsertExpense } =
      await import('@/features/expenses/actions/expense-actions');
    await expect(upsertExpense(validExpense)).rejects.toThrow(
      'child encryption failed'
    );
    expect(fake.calls.rpc).toEqual([]);
    expect(fake.calls.from).toEqual([]);
  });
  it('encrypts fields and splits in one RPC without owner or child parent fields', async () => {
    const fake = setSupabase();
    const { upsertExpense } =
      await import('@/features/expenses/actions/expense-actions');
    await upsertExpense(validExpense);
    expect(fake.calls.from).toEqual([]);
    expect(fake.calls.rpc).toHaveLength(1);
    const { name } = fake.calls.rpc[0];
    const args = fake.calls.rpc[0].args as Record<string, unknown>;
    expect(name).toBe('replace_expense_record');
    const row = args.p_record as Record<string, string>;
    expect(row.id).toBe('exp1');
    expect(row.date).toBe('2026-06-01T00:00:00.000Z');
    expect(row).not.toHaveProperty('user_id');
    expect(await decryptPayload(row.item, DEK)).toBe('Dinner');
    expect(await decryptPayload(row.info, DEK)).toBe('team');
    expect(await decryptPayload(row.amount, DEK)).toBe('40');
    expect(row.split_type).toBe('shared');
    const splits = args.p_splits as Array<Record<string, unknown>>;
    expect(splits[0]).not.toHaveProperty('expense_id');
    expect(splits[0].person).toBe('Alice');
    expect(splits[0].settled).toBe(false);
    expect(await decryptPayload(splits[0].amount as string, DEK)).toBe('20');
  });
  it('rejects invalid input before database access', async () => {
    const fake = setSupabase();
    const { upsertExpense } =
      await import('@/features/expenses/actions/expense-actions');
    await expect(
      upsertExpense({ ...validExpense, amount: 0 })
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    expect(fake.calls.rpc).toEqual([]);
    expect(fake.calls.from).toEqual([]);
  });
  it('clears stale splits for a self expense', async () => {
    const fake = setSupabase();
    const { upsertExpense } =
      await import('@/features/expenses/actions/expense-actions');
    await upsertExpense({ ...validExpense, amount: 10, splitType: 'self' });
    expect(
      (fake.calls.rpc[0].args as Record<string, unknown>).p_splits
    ).toEqual([]);
  });
  it('fails closed with an opaque RPC error', async () => {
    const fake = setSupabase({
      rpcError: {
        replace_expense_record: { message: 'private constraint details' },
      },
    });
    const { upsertExpense } =
      await import('@/features/expenses/actions/expense-actions');
    await expect(upsertExpense(validExpense)).rejects.toThrow(
      'expense save failed'
    );
    expect(fake.calls.from).toEqual([]);
  });
});

describe('expense-actions — deleteExpense', () => {
  it('issues a scoped delete on expense_records', async () => {
    const fake = setSupabase();
    const { deleteExpense } =
      await import('@/features/expenses/actions/expense-actions');
    await deleteExpense('exp1');
    expect(fake.calls.from).toContain('expense_records');
    expect(fake.calls.delete).toBe(1);
    expect(
      fake.calls.queries.find(
        (query) =>
          query.table === 'expense_records' && query.operation === 'delete'
      )?.eq
    ).toEqual([
      { column: 'id', value: 'exp1' },
      { column: 'user_id', value: USER_ID },
    ]);
  });

  it('surfaces an opaque error on a delete failure', async () => {
    setSupabase({ selectError: { message: 'permission denied' } });
    const { deleteExpense } =
      await import('@/features/expenses/actions/expense-actions');
    await expect(deleteExpense('exp1')).rejects.toThrow(
      'expense delete failed'
    );
  });
});

describe('expense-actions — settleSplit', () => {
  it('updates the settled flag for one person on one expense', async () => {
    const fake = setSupabase();
    const { settleSplit } =
      await import('@/features/expenses/actions/expense-actions');
    await settleSplit('exp1', 'Alice', true);
    expect(
      fake.calls.queries.find((query) => query.operation === 'update')?.eq
    ).toEqual([
      { column: 'expense_id', value: 'exp1' },
      { column: 'person', value: 'Alice' },
    ]);
    expect(fake.calls.from).toContain('expense_splits');
    expect(fake.calls.update[0]).toEqual({ settled: true });
  });

  it('surfaces an opaque error on failure', async () => {
    setSupabase({ selectError: { message: 'permission denied' } });
    const { settleSplit } =
      await import('@/features/expenses/actions/expense-actions');
    await expect(settleSplit('exp1', 'Alice', true)).rejects.toThrow(
      'expense settle split failed'
    );
  });
});

describe('expense-actions — settleMonthSplits', () => {
  it('updates the settled flag across many expenses for one person', async () => {
    const fake = setSupabase();
    const { settleMonthSplits } =
      await import('@/features/expenses/actions/expense-actions');
    await settleMonthSplits(['exp1', 'exp2'], 'Alice', true);
    expect(
      fake.calls.queries.find((query) => query.operation === 'update')
    ).toMatchObject({
      eq: [{ column: 'person', value: 'Alice' }],
      in: [{ column: 'expense_id', values: ['exp1', 'exp2'] }],
    });
    expect(fake.calls.update[0]).toEqual({ settled: true });
  });

  it('surfaces an opaque error on failure', async () => {
    setSupabase({ selectError: { message: 'permission denied' } });
    const { settleMonthSplits } =
      await import('@/features/expenses/actions/expense-actions');
    await expect(settleMonthSplits(['exp1'], 'Alice', false)).rejects.toThrow(
      'expense settle month failed'
    );
  });
});

describe('expense-actions — getDistinctPeople', () => {
  it('dedupes and sorts split persons', async () => {
    setSupabase({
      selectDataByTable: {
        expense_splits: [
          { person: 'Bob' },
          { person: 'Alice' },
          { person: 'Alice' },
          { person: '' },
        ],
      },
    });
    const { getDistinctPeople } =
      await import('@/features/expenses/actions/expense-actions');
    expect(await getDistinctPeople()).toEqual(['Alice', 'Bob']);
  });

  it('surfaces an opaque error on a read failure', async () => {
    setSupabase({ selectError: { message: 'permission denied' } });
    const { getDistinctPeople } =
      await import('@/features/expenses/actions/expense-actions');
    await expect(getDistinctPeople()).rejects.toThrow('people read failed');
  });
});

describe('expense-actions — kind', () => {
  it('stores a non-expense kind as ciphertext in the RPC record', async () => {
    const fake = setSupabase();
    const { upsertExpense } =
      await import('@/features/expenses/actions/expense-actions');
    await upsertExpense({
      ...validExpense,
      splitType: 'self',
      splits: [],
      kind: 'card_repayment',
    });
    const record = (fake.calls.rpc[0].args as Record<string, unknown>)
      .p_record as Record<string, string>;
    expect(record.kind).not.toBe('card_repayment');
    expect(await decryptPayload(record.kind, DEK)).toBe('card_repayment');
  });

  it('sends a null kind for plain expenses', async () => {
    const fake = setSupabase();
    const { upsertExpense } =
      await import('@/features/expenses/actions/expense-actions');
    await upsertExpense(validExpense);
    const record = (fake.calls.rpc[0].args as Record<string, unknown>)
      .p_record as Record<string, unknown>;
    expect(record.kind).toBeNull();
  });

  it('rejects a refund with a shared split before any database call', async () => {
    const fake = setSupabase();
    const { upsertExpense } =
      await import('@/features/expenses/actions/expense-actions');
    await expect(
      upsertExpense({ ...validExpense, kind: 'refund' })
    ).rejects.toThrow();
    expect(fake.calls.rpc).toEqual([]);
  });

  it('decrypts kind on read and leaves it absent for null rows', async () => {
    const base = {
      date: '2026-06-01',
      type: 'groceries',
      item: await encryptPayload('x', DEK),
      info: await encryptPayload('', DEK),
      amount: await encryptPayload('9', DEK),
      split_type: 'self',
    };
    setSupabase({
      selectDataByTable: {
        expense_records: [
          { ...base, id: 'r', kind: await encryptPayload('refund', DEK) },
          { ...base, id: 'n', kind: null },
        ],
        expense_splits: [],
      },
    });
    const { getExpenses } =
      await import('@/features/expenses/actions/expense-actions');
    const result = await getExpenses();
    expect(result.find((e) => e.id === 'r')?.kind).toBe('refund');
    expect(result.find((e) => e.id === 'n')).not.toHaveProperty('kind');
  });

  it('treats an unknown or corrupt kind as a plain expense', async () => {
    const base = {
      date: '2026-06-01',
      type: 'groceries',
      item: await encryptPayload('x', DEK),
      info: await encryptPayload('', DEK),
      amount: await encryptPayload('9', DEK),
      split_type: 'self',
    };
    setSupabase({
      selectDataByTable: {
        expense_records: [
          { ...base, id: 'u', kind: await encryptPayload('bogus', DEK) },
          { ...base, id: 'o', kind: await encryptPayload('Refund', DEK) },
        ],
        expense_splits: [],
      },
    });
    const { getExpenses } =
      await import('@/features/expenses/actions/expense-actions');
    const result = await getExpenses();
    expect(result).toHaveLength(2);
    for (const expense of result) expect(expense).not.toHaveProperty('kind');
  });
});

describe('expense-actions — capture marker', () => {
  const marker = {
    v: 1 as const,
    card: 'DBS Altitude',
    at: '2026-12-10T12:30:00Z',
    sgd: true,
  };
  const base = async () => ({
    date: '2026-06-01',
    type: 'groceries',
    item: await encryptPayload('x', DEK),
    info: await encryptPayload('', DEK),
    amount: await encryptPayload('9', DEK),
    split_type: 'self',
    kind: null,
  });

  it('seals a marker on a new row and sends null otherwise', async () => {
    const fake = setSupabase();
    const { upsertExpense } =
      await import('@/features/expenses/actions/expense-actions');
    await upsertExpense({
      ...validExpense,
      splitType: 'self',
      splits: [],
      capture: marker,
    });
    await upsertExpense(validExpense);
    const [captured, plain] = fake.calls.rpc.map(
      (c) => (c.args as { p_record: Record<string, string | null> }).p_record
    );
    expect(captured.capture).not.toContain('DBS');
    expect(JSON.parse(await decryptPayload(captured.capture!, DEK))).toEqual(
      marker
    );
    expect(plain.capture).toBeNull();
  });

  it('re-seals the marker when an edit round-trips the row', async () => {
    const fake = setSupabase();
    const { upsertExpense } =
      await import('@/features/expenses/actions/expense-actions');
    await upsertExpense({
      ...validExpense,
      splitType: 'self',
      splits: [],
      info: 'edited',
      capture: marker,
    });
    const record = (fake.calls.rpc[0].args as Record<string, unknown>)
      .p_record as Record<string, string>;
    expect(JSON.parse(await decryptPayload(record.capture, DEK))).toEqual(
      marker
    );
  });

  it('rejects a malformed marker before any database call', async () => {
    const fake = setSupabase();
    const { upsertExpense } =
      await import('@/features/expenses/actions/expense-actions');
    await expect(
      upsertExpense({
        ...validExpense,
        capture: { ...marker, v: 2 } as never,
      })
    ).rejects.toThrow();
    expect(fake.calls.rpc).toEqual([]);
  });

  it('reads a valid marker and treats corrupt ones as absent', async () => {
    setSupabase({
      selectDataByTable: {
        expense_records: [
          {
            ...(await base()),
            id: 'ok',
            capture: await encryptPayload(JSON.stringify(marker), DEK),
          },
          {
            ...(await base()),
            id: 'bad-shape',
            capture: await encryptPayload('{"v":1}', DEK),
          },
          {
            ...(await base()),
            id: 'bad-json',
            capture: await encryptPayload('not json', DEK),
          },
          { ...(await base()), id: 'garbage', capture: 'not-ciphertext' },
          { ...(await base()), id: 'none', capture: null },
        ],
        expense_splits: [],
      },
    });
    const { getExpenses } =
      await import('@/features/expenses/actions/expense-actions');
    const result = await getExpenses();
    expect(result.find((e) => e.id === 'ok')?.capture).toEqual(marker);
    for (const id of ['bad-shape', 'bad-json', 'garbage', 'none'])
      expect(result.find((e) => e.id === id)).not.toHaveProperty('capture');
  });
});

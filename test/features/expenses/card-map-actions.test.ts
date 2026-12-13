import {
  getCardMap,
  saveCardMap,
} from '@/features/expenses/actions/card-map-actions';
import { decryptPayload, encryptPayload } from '@/lib/crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeFakeSupabase } from '../../helpers/fake-supabase';

const key = Buffer.alloc(32, 7);
const mocks = vi.hoisted(() => ({ context: vi.fn() }));
vi.mock('@/lib/action-guard', () => ({ requireActionContext: mocks.context }));

const entries = [
  { walletCard: 'Alpha Pass', bank: 'dbs' as const, cardLabel: 'DBS Alpha' },
];

function setup(options: Parameters<typeof makeFakeSupabase>[0] = {}) {
  const fake = makeFakeSupabase(options);
  mocks.context.mockResolvedValue({
    userId: 'synthetic-owner',
    dek: key,
    supabase: fake.client,
  });
  return fake;
}

beforeEach(() => vi.clearAllMocks());

describe('card map actions', () => {
  it('rejects before any database access when the guard fails', async () => {
    const fake = setup();
    mocks.context.mockRejectedValue(new Error('Vault is locked.'));
    await expect(getCardMap()).rejects.toThrow('Vault is locked.');
    await expect(saveCardMap(entries)).rejects.toThrow('Vault is locked.');
    expect(fake.calls.from).toEqual([]);
  });

  it('saves one encrypted blob for the owner', async () => {
    const fake = setup();
    await saveCardMap(entries);
    const [row] = fake.calls.upsert as Array<{
      user_id: string;
      payload: string;
    }>;
    expect(row?.user_id).toBe('synthetic-owner');
    expect(row?.payload).not.toContain('Alpha');
    expect(JSON.parse(decryptPayload(row?.payload ?? '', key))).toEqual(
      entries
    );
  });

  it('rejects an invalid mapping without writing', async () => {
    const fake = setup();
    await expect(
      saveCardMap([{ ...entries[0]!, bank: 'uob' as 'dbs' }])
    ).rejects.toThrow('invalid input');
    expect(fake.calls.upsert).toEqual([]);
  });

  it('reads and decrypts the stored map, empty when none', async () => {
    setup({
      selectData: { payload: encryptPayload(JSON.stringify(entries), key) },
    });
    await expect(getCardMap()).resolves.toEqual(entries);
    setup({ selectData: null });
    await expect(getCardMap()).resolves.toEqual([]);
  });

  it('returns opaque errors that do not name the table', async () => {
    setup({ selectError: { message: 'relation expense_card_map', code: 'X' } });
    const read = await getCardMap().catch((e: Error) => e);
    expect((read as Error).message).not.toContain('expense_card_map');
    setup({ upsertError: { message: 'expense_card_map_pkey', code: '23505' } });
    const write = await saveCardMap(entries).catch((e: Error) => e);
    expect((write as Error).message).not.toContain('expense_card_map');
  });
});

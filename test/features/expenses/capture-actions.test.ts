import { captureExpense } from '@/features/expenses/actions/capture-actions';
import { deriveCaptureId } from '@/features/expenses/lib/capture-id';
import { decryptPayload } from '@/lib/crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeFakeSupabase } from '../../helpers/fake-supabase';

const dek = Buffer.alloc(32, 7);
const mocks = vi.hoisted(() => ({ context: vi.fn() }));
vi.mock('@/lib/action-guard', () => ({ requireActionContext: mocks.context }));

const input = {
  amountCents: 1230,
  merchant: 'Invented Cafe',
  card: 'Test Card',
  type: 'food_drink',
  at: '2026-12-13T10:15:30+08:00',
  sgd: true,
};

function setup(options: Parameters<typeof makeFakeSupabase>[0] = {}) {
  const fake = makeFakeSupabase(options);
  mocks.context.mockResolvedValue({
    userId: 'synthetic-owner',
    dek,
    supabase: fake.client,
  });
  return fake;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-13T12:00:00+08:00'));
});
afterEach(() => vi.useRealTimers());

describe('captureExpense', () => {
  it('encrypts the payload and marker, with plaintext limited to metadata', async () => {
    const fake = setup();
    const outcome = await captureExpense(input);
    const row = fake.calls.insert[0] as Record<string, string>;
    expect(outcome).toEqual({ status: 'saved', id: row.id });
    expect(row.id).toBe(deriveCaptureId(dek, input));
    expect(row.id.startsWith('cap_')).toBe(true);
    expect(row.date).toBe('2026-12-13T00:00:00.000Z');
    expect(row.type).toBe('food_drink');
    expect(row.split_type).toBe('self');
    expect(decryptPayload(row.item!, dek)).toBe('Invented Cafe');
    expect(decryptPayload(row.amount!, dek)).toBe('12.3');
    expect(JSON.parse(decryptPayload(row.capture!, dek))).toEqual({
      v: 1,
      card: 'Test Card',
      at: input.at,
      sgd: true,
    });
    expect(JSON.stringify(row)).not.toContain('Invented Cafe');
    expect(JSON.stringify(row)).not.toContain('Test Card');
  });

  it('reports a duplicate on 23505', async () => {
    setup({ insertError: { message: 'duplicate key', code: '23505' } });
    expect(await captureExpense(input)).toEqual({ status: 'duplicate' });
  });

  it('returns an opaque unavailable on other errors', async () => {
    setup({
      insertError: { message: 'relation expense_records', code: '42P01' },
    });
    const outcome = await captureExpense(input);
    expect(outcome).toEqual({ status: 'unavailable' });
    expect(JSON.stringify(outcome)).not.toContain('expense_records');
  });

  it('inserts nothing when the vault is locked', async () => {
    const fake = makeFakeSupabase();
    mocks.context.mockRejectedValue(new Error('Vault is locked'));
    expect(await captureExpense(input)).toEqual({ status: 'unavailable' });
    expect(fake.calls.insert).toHaveLength(0);
  });

  it('rejects invalid input before any context lookup', async () => {
    expect(await captureExpense({ ...input, amountCents: -1 })).toEqual({
      status: 'invalid',
    });
    expect(await captureExpense({ ...input, extra: 1 })).toEqual({
      status: 'invalid',
    });
    expect(mocks.context).not.toHaveBeenCalled();
  });

  it('rejects a timestamp outside the capture window', async () => {
    expect(
      await captureExpense({ ...input, at: '2020-01-01T00:00:00.000Z' })
    ).toEqual({ status: 'invalid' });
    expect(mocks.context).not.toHaveBeenCalled();
  });

  it('uses a random id when saving as new', async () => {
    const fake = setup();
    await captureExpense({ ...input, saveAsNew: true });
    const row = fake.calls.insert[0] as { id: string };
    expect(row.id).not.toBe(deriveCaptureId(dek, input));
    expect(row.id.startsWith('cap_')).toBe(false);
  });
});

describe('deriveCaptureId', () => {
  const parts = {
    amountCents: 1230,
    merchant: 'Cafe',
    card: 'Card',
    at: input.at,
  };

  it('is deterministic and ignores case, whitespace and sub-minute time', () => {
    const id = deriveCaptureId(dek, parts);
    expect(deriveCaptureId(dek, parts)).toBe(id);
    expect(
      deriveCaptureId(dek, {
        ...parts,
        merchant: ' CAFE ',
        card: 'card',
        at: '2026-12-13T10:15:59+08:00',
      })
    ).toBe(id);
  });

  it('differs by DEK, amount and minute, and carries no plaintext', () => {
    const id = deriveCaptureId(dek, parts);
    expect(deriveCaptureId(Buffer.alloc(32, 8), parts)).not.toBe(id);
    expect(deriveCaptureId(dek, { ...parts, amountCents: 1231 })).not.toBe(id);
    expect(
      deriveCaptureId(dek, { ...parts, at: '2026-12-13T10:16:00+08:00' })
    ).not.toBe(id);
    expect(id.toLowerCase()).not.toContain('cafe');
    expect(id).toHaveLength(36);
  });
});

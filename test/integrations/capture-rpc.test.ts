import {
  authenticateCaptureKey,
  createCaptureKey,
  createCaptureKeypair,
  discardCapture,
  discardCapturesByKey,
  fileCapture,
  holdCapture,
  ingestCapture,
  resetCaptureKeypair,
  revokeCaptureKey,
} from '@/integrations/services/capture-rpc';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ rpc }) }));

const ID = '11111111-1111-4111-8111-111111111111';
const answer = (data: unknown) => rpc.mockResolvedValue({ data, error: null });
const EXPENSE = {
  id: 'e',
  date: '2026-12-23T00:00:00.000Z',
  type: 'other',
  item: 'i',
  info: '',
  amount: 'a',
  capture: 'c',
};

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://localhost');
  vi.stubEnv('SUPABASE_SECRET_KEY', 'secret');
  rpc.mockReset();
});
afterEach(() => vi.unstubAllEnvs());

describe('capture RPC wrappers', () => {
  it('authenticates a key, or returns null', async () => {
    answer([{ key_id: ID, public_key: 'pk' }]);
    await expect(authenticateCaptureKey('hash')).resolves.toEqual({
      keyId: ID,
      publicKey: 'pk',
    });
    answer([]);
    await expect(authenticateCaptureKey('hash')).resolves.toBeNull();
    expect(rpc).toHaveBeenLastCalledWith('capture_authenticate', {
      p_key_hash: 'hash',
    });
  });

  it('maps both create-key shapes', async () => {
    answer([{ status: 'created', key_id: ID }]);
    await expect(createCaptureKey(ID, 'h', 'c')).resolves.toEqual({
      status: 'created',
      keyId: ID,
    });
    answer([{ status: 'limit', key_id: null }]);
    await expect(createCaptureKey(ID, 'h', 'c')).resolves.toEqual({
      status: 'limit',
    });
  });

  it('passes the parameters each function declares', async () => {
    answer('stored');
    await ingestCapture({ keyId: ID, dedupeTag: 't', sealed: 's' });
    expect(rpc).toHaveBeenLastCalledWith('capture_ingest', {
      p_key_id: ID,
      p_dedupe_tag: 't',
      p_sealed: 's',
    });
    answer('created');
    await createCaptureKeypair(ID, 'pk', 'w', 'c');
    expect(rpc).toHaveBeenLastCalledWith('capture_create_keypair', {
      p_user_id: ID,
      p_public_key: 'pk',
      p_wrapped_private_key: 'w',
      p_vault_check: 'c',
    });
    answer(true);
    await revokeCaptureKey(ID, 'k');
    await discardCapture(ID, 'r');
    await holdCapture(ID, 'r', 'unreadable');
    await resetCaptureKeypair(ID, 'pk');
    answer(3);
    await expect(discardCapturesByKey(ID, 'k')).resolves.toBe(3);
    answer('filed');
    await fileCapture(ID, 'r', EXPENSE, { allowHeld: false });
    expect(rpc).toHaveBeenLastCalledWith('capture_file', {
      p_user_id: ID,
      p_inbox_id: 'r',
      p_allow_held: false,
      p_expense_id: 'e',
      p_date: EXPENSE.date,
      p_type: 'other',
      p_item: 'i',
      p_info: '',
      p_amount: 'a',
      p_capture: 'c',
    });
  });

  it.each([
    ['a database error', { data: null, error: { message: 'secret detail' } }],
    ['an unexpected shape', { data: 'nonsense', error: null }],
  ])('fails opaquely on %s', async (_label, response) => {
    rpc.mockResolvedValue(response);
    await expect(revokeCaptureKey(ID, 'k')).rejects.toThrow(
      /^Capture service unavailable$/
    );
  });

  it('fails when the service credential is missing', async () => {
    vi.stubEnv('SUPABASE_SECRET_KEY', '');
    await expect(discardCapture(ID, 'r')).rejects.toThrow(
      'Capture service unavailable'
    );
    expect(rpc).not.toHaveBeenCalled();
  });
});

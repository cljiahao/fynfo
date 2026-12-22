import {
  checkCaptureKeypair,
  ensureCaptureKeypair,
  unwrapCapturePrivateKey,
  wrapCapturePrivateKey,
} from '@/lib/capture-keypair';
import { encryptPayload } from '@/lib/crypto';
import {
  generateJournalKeyPair,
  open,
  publicKeyFromPrivate,
  seal,
  SealedBoxError,
} from '@/lib/sealed-box';
import { VAULT_CANARY } from '@/lib/vault-canary';
import type { SupabaseClient } from '@supabase/supabase-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.hoisted(() => ({
  createCaptureKeypair: vi.fn(),
  resetCaptureKeypair: vi.fn(),
}));
vi.mock('@/integrations/services/capture-rpc', () => rpc);
const cookieDelete = vi.fn();
vi.mock('next/headers', () => ({
  cookies: async () => ({ delete: cookieDelete }),
}));

const USER = '11111111-1111-4111-8111-111111111111';
const OTHER_USER = '22222222-2222-4222-8222-222222222222';
const DEK = Buffer.alloc(32, 1);
const STALE_DEK = Buffer.alloc(32, 2);
const CANARY = encryptPayload(VAULT_CANARY, DEK);

type Row = { public_key: string; wrapped_private_key: string };

let row: Row | null;
let rowError: { code: string } | null;
const supabase = {
  from: (table: string) => ({
    select: () => ({
      eq: () => ({
        maybeSingle: async () =>
          table === 'users_profile'
            ? { data: { vault_check_v2: CANARY }, error: null }
            : { data: row, error: rowError },
      }),
    }),
  }),
} as unknown as SupabaseClient;

const pair = generateJournalKeyPair();
function storedRow(overrides: Partial<Row> = {}): Row {
  return {
    public_key: pair.publicKey.toString('base64'),
    wrapped_private_key: wrapCapturePrivateKey(pair.privateKey, DEK, USER),
    ...overrides,
  };
}

beforeEach(() => {
  row = null;
  rowError = null;
  cookieDelete.mockClear();
  rpc.resetCaptureKeypair.mockReset().mockResolvedValue(true);
  rpc.createCaptureKeypair
    .mockReset()
    .mockImplementation(async (_user, publicKey, wrapped) => {
      row = { public_key: publicKey, wrapped_private_key: wrapped };
      return 'created';
    });
});

describe('capture private key wrap', () => {
  it('round-trips and derives the public key that opens sealed captures', () => {
    const wrapped = wrapCapturePrivateKey(pair.privateKey, DEK, USER);
    const privateKey = unwrapCapturePrivateKey(wrapped, DEK, USER);
    expect(privateKey).toEqual(pair.privateKey);
    expect(publicKeyFromPrivate(privateKey)).toEqual(pair.publicKey);
    expect(open(privateKey, seal(pair.publicKey, 'tap')).toString()).toBe(
      'tap'
    );
  });

  it.each([
    [
      'plain DEK ciphertext',
      () => encryptPayload(pair.privateKey.toString('base64'), DEK),
    ],
    [
      'a wrap for another user',
      () => wrapCapturePrivateKey(pair.privateKey, DEK, OTHER_USER),
    ],
    [
      'a wrap under another DEK',
      () => wrapCapturePrivateKey(pair.privateKey, STALE_DEK, USER),
    ],
  ])('rejects %s', (_label, wrapped) => {
    expect(() => unwrapCapturePrivateKey(wrapped(), DEK, USER)).toThrow(
      SealedBoxError
    );
  });

  it('refuses a private key of the wrong size', () => {
    expect(() => wrapCapturePrivateKey(Buffer.alloc(31), DEK, USER)).toThrow(
      SealedBoxError
    );
  });
});

describe('checkCaptureKeypair', () => {
  it('reports no keypair without writing', async () => {
    await expect(checkCaptureKeypair(supabase, USER, DEK)).resolves.toEqual({
      status: 'none',
    });
    expect(rpc.resetCaptureKeypair).not.toHaveBeenCalled();
  });

  it('returns both keys when the stored public key matches', async () => {
    row = storedRow();
    await expect(checkCaptureKeypair(supabase, USER, DEK)).resolves.toEqual({
      status: 'ok',
      publicKey: pair.publicKey,
      privateKey: pair.privateKey,
    });
  });

  it.each([
    [
      'a swapped public key',
      () => ({
        public_key: generateJournalKeyPair().publicKey.toString('base64'),
      }),
    ],
    [
      'an unwrap failure',
      () => ({
        wrapped_private_key: encryptPayload(
          pair.privateKey.toString('base64'),
          DEK
        ),
      }),
    ],
  ])('resets capture on %s', async (_label, overrides) => {
    row = storedRow(overrides());
    await expect(checkCaptureKeypair(supabase, USER, DEK)).resolves.toEqual({
      status: 'reset',
    });
    expect(rpc.resetCaptureKeypair).toHaveBeenCalledWith(USER, row.public_key);
  });

  it('locks a stale DEK and deletes nothing', async () => {
    row = storedRow();
    await expect(
      checkCaptureKeypair(supabase, USER, STALE_DEK)
    ).rejects.toMatchObject({ code: 'VAULT_LOCKED' });
    expect(rpc.resetCaptureKeypair).not.toHaveBeenCalled();
    expect(cookieDelete).toHaveBeenCalledWith('fynfo_vault_dek');
  });

  it('treats a failed read as no verdict on the key', async () => {
    rowError = { code: 'XX000' };
    await expect(
      checkCaptureKeypair(supabase, USER, DEK)
    ).rejects.toMatchObject({ code: 'INTERNAL' });
    expect(rpc.resetCaptureKeypair).not.toHaveBeenCalled();
    expect(cookieDelete).not.toHaveBeenCalled();
  });

  it('fails without a warning when the stored key changed meanwhile', async () => {
    row = storedRow({ wrapped_private_key: 'broken' });
    rpc.resetCaptureKeypair.mockResolvedValue(false);
    await expect(
      checkCaptureKeypair(supabase, USER, DEK)
    ).rejects.toMatchObject({ code: 'INTERNAL' });
  });
});

describe('ensureCaptureKeypair', () => {
  it('creates once, wrapped for this user, with the checked canary', async () => {
    const result = await ensureCaptureKeypair(supabase, USER, DEK, CANARY);
    expect(result.reset).toBe(false);
    expect(rpc.createCaptureKeypair).toHaveBeenCalledWith(
      USER,
      result.publicKey.toString('base64'),
      row?.wrapped_private_key,
      CANARY
    );
    expect(
      publicKeyFromPrivate(
        unwrapCapturePrivateKey(row?.wrapped_private_key ?? '', DEK, USER)
      )
    ).toEqual(result.publicKey);

    await ensureCaptureKeypair(supabase, USER, DEK, CANARY);
    expect(rpc.createCaptureKeypair).toHaveBeenCalledTimes(1);
  });

  it('replaces a failed keypair and says so', async () => {
    row = storedRow({ wrapped_private_key: 'broken' });
    rpc.resetCaptureKeypair.mockImplementation(async () => {
      row = null;
      return true;
    });
    await expect(
      ensureCaptureKeypair(supabase, USER, DEK, CANARY)
    ).resolves.toMatchObject({ reset: true });
  });

  it('locks the session and creates nothing when the canary is stale', async () => {
    rpc.createCaptureKeypair.mockResolvedValue('stale');
    await expect(
      ensureCaptureKeypair(supabase, USER, DEK, CANARY)
    ).rejects.toMatchObject({ code: 'VAULT_LOCKED' });
    expect(row).toBeNull();
    expect(cookieDelete).toHaveBeenCalledWith('fynfo_vault_dek');
  });

  it('fails when the keypair cannot be read back', async () => {
    rpc.createCaptureKeypair.mockResolvedValue('exists');
    await expect(
      ensureCaptureKeypair(supabase, USER, DEK, CANARY)
    ).rejects.toMatchObject({ code: 'INTERNAL' });
  });
});

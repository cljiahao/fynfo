import {
  countPendingCaptures,
  createCaptureKeyAction,
  listCaptureKeys,
  revokeCaptureKeyAction,
} from '@/features/capture-keys/actions/capture-keys-actions';
import { wrapCapturePrivateKey } from '@/lib/capture-keypair';
import { encryptPayload } from '@/lib/crypto';
import { generateJournalKeyPair } from '@/lib/sealed-box';
import { VAULT_CANARY } from '@/lib/vault-canary';
import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const USER = '11111111-1111-4111-8111-111111111111';
const KEY_ID = '22222222-2222-4222-8222-222222222222';
const DEK = Buffer.alloc(32, 1);
const STALE_DEK = Buffer.alloc(32, 2);
const CANARY = encryptPayload(VAULT_CANARY, DEK);

const h = vi.hoisted(() => ({
  dek: null as Buffer | null,
  keypair: null as {
    public_key: string;
    wrapped_private_key: string;
  } | null,
  cookieDelete: vi.fn(),
  from: vi.fn(),
  rpc: {
    createCaptureKey: vi.fn(),
    createCaptureKeypair: vi.fn(),
    resetCaptureKeypair: vi.fn(),
    revokeCaptureKey: vi.fn(),
    discardCapturesByKey: vi.fn(),
  },
}));

vi.mock('@/integrations/services/capture-rpc', () => h.rpc);
vi.mock('next/headers', () => ({
  cookies: async () => ({ delete: h.cookieDelete }),
}));
vi.mock('@/lib/auth-guard', () => ({ requireUserId: async () => USER }));
vi.mock('@/lib/keystore', () => ({ getVaultDekSession: async () => h.dek }));
vi.mock('@/integrations/services/supabase', () => ({
  createSupabaseServerClient: async () => ({ from: h.from }),
}));

beforeEach(() => {
  h.dek = DEK;
  h.keypair = null;
  h.cookieDelete.mockClear();
  h.from.mockReset().mockImplementation((table: string) => ({
    select: () => ({
      eq: () => ({
        maybeSingle: async () =>
          table === 'users_profile'
            ? { data: { vault_check_v2: CANARY }, error: null }
            : { data: h.keypair, error: null },
        is: () => ({
          order: async () => ({
            data: [
              {
                id: KEY_ID,
                created_at: '2026-12-23T00:00:00Z',
                last_used_at: null,
              },
            ],
            error: null,
          }),
        }),
      }),
    }),
  }));
  h.rpc.createCaptureKeypair
    .mockReset()
    .mockImplementation(async (_user, publicKey, wrapped) => {
      h.keypair = { public_key: publicKey, wrapped_private_key: wrapped };
      return 'created';
    });
  h.rpc.createCaptureKey
    .mockReset()
    .mockResolvedValue({ status: 'created', keyId: KEY_ID });
  h.rpc.resetCaptureKeypair.mockReset().mockImplementation(async () => {
    h.keypair = null;
    return true;
  });
  h.rpc.revokeCaptureKey.mockReset().mockResolvedValue(true);
  h.rpc.discardCapturesByKey.mockReset().mockResolvedValue(3);
});

function expectNoMutation() {
  for (const mutation of Object.values(h.rpc)) {
    expect(mutation).not.toHaveBeenCalled();
  }
}

describe('locked vault', () => {
  it('refuses to create, revoke or list', async () => {
    h.dek = null;
    await expect(createCaptureKeyAction()).resolves.toMatchObject({
      ok: false,
      message: expect.stringContaining('locked'),
    });
    await expect(
      revokeCaptureKeyAction({ keyId: KEY_ID, discardPending: true })
    ).resolves.toMatchObject({ ok: false });
    await expect(listCaptureKeys()).rejects.toThrow('locked');
    expect(h.from).not.toHaveBeenCalled();
    expectNoMutation();
  });
});

describe('stale DEK', () => {
  beforeEach(() => {
    h.dek = STALE_DEK;
  });

  it('creates no key or keypair and deletes the DEK cookie', async () => {
    await expect(createCaptureKeyAction()).resolves.toMatchObject({
      ok: false,
      message: expect.stringContaining('locked'),
    });
    expectNoMutation();
    expect(h.cookieDelete).toHaveBeenCalledWith('fynfo_vault_dek');
  });

  it.each([true, false])(
    'revokes and discards nothing (discardPending %s)',
    async (discardPending) => {
      await expect(
        revokeCaptureKeyAction({ keyId: KEY_ID, discardPending })
      ).resolves.toMatchObject({ ok: false });
      expectNoMutation();
      expect(h.cookieDelete).toHaveBeenCalledWith('fynfo_vault_dek');
    }
  );

  it('deletes the cookie when the vault changes under the create lock', async () => {
    h.dek = DEK;
    h.rpc.createCaptureKey.mockResolvedValue({ status: 'stale' });
    await expect(createCaptureKeyAction()).resolves.toMatchObject({
      ok: false,
      message: expect.stringContaining('locked'),
    });
    expect(h.cookieDelete).toHaveBeenCalledWith('fynfo_vault_dek');
  });
});

describe('create', () => {
  it('returns the secret once and stores only its hash', async () => {
    const result = await createCaptureKeyAction();
    if (!result.ok) throw new Error('expected a key');
    expect(result.secret).toMatch(/^fynfo_cap_[A-Za-z0-9_-]{43}$/);
    expect(result.reset).toBe(false);
    expect(h.rpc.createCaptureKey).toHaveBeenCalledWith(
      USER,
      createHash('sha256').update(result.secret).digest('hex'),
      CANARY
    );
    const stored = JSON.stringify([
      h.rpc.createCaptureKey.mock.calls,
      h.rpc.createCaptureKeypair.mock.calls,
    ]);
    expect(stored).not.toContain(result.secret);
    expect(JSON.stringify(await listCaptureKeys())).not.toContain(
      result.secret
    );
  });

  it('creates the keypair before the key', async () => {
    await createCaptureKeyAction();
    expect(h.rpc.createCaptureKeypair.mock.invocationCallOrder[0]).toBeLessThan(
      h.rpc.createCaptureKey.mock.invocationCallOrder[0]
    );
  });

  it('reports a reset keypair', async () => {
    const other = generateJournalKeyPair();
    h.keypair = {
      public_key: other.publicKey.toString('base64'),
      wrapped_private_key: wrapCapturePrivateKey(
        generateJournalKeyPair().privateKey,
        DEK,
        USER
      ),
    };
    await expect(createCaptureKeyAction()).resolves.toMatchObject({
      ok: true,
      reset: true,
    });
  });

  it.each([
    ['throws', () => Promise.reject(new Error('db detail'))],
    ['is stale', () => Promise.resolve({ status: 'stale' })],
  ])(
    'still reports the reset when the key create %s',
    async (_name, create) => {
      h.keypair = {
        public_key: generateJournalKeyPair().publicKey.toString('base64'),
        wrapped_private_key: wrapCapturePrivateKey(
          generateJournalKeyPair().privateKey,
          DEK,
          USER
        ),
      };
      h.rpc.createCaptureKey.mockImplementation(create);
      await expect(createCaptureKeyAction()).resolves.toMatchObject({
        ok: false,
        reset: true,
      });
    }
  );

  it('refuses a third active key', async () => {
    h.rpc.createCaptureKey.mockResolvedValue({ status: 'limit' });
    await expect(createCaptureKeyAction()).resolves.toMatchObject({
      ok: false,
      message: expect.stringContaining('2 active keys'),
    });
  });
});

describe('revoke', () => {
  it('revokes without discarding by default', async () => {
    await expect(
      revokeCaptureKeyAction({ keyId: KEY_ID, discardPending: false })
    ).resolves.toEqual({ ok: true, discarded: 0 });
    expect(h.rpc.revokeCaptureKey).toHaveBeenCalledWith(USER, KEY_ID);
    expect(h.rpc.discardCapturesByKey).not.toHaveBeenCalled();
  });

  it('revokes, then discards the pending taps when asked', async () => {
    await expect(
      revokeCaptureKeyAction({ keyId: KEY_ID, discardPending: true })
    ).resolves.toEqual({ ok: true, discarded: 3 });
    expect(h.rpc.revokeCaptureKey.mock.invocationCallOrder[0]).toBeLessThan(
      h.rpc.discardCapturesByKey.mock.invocationCallOrder[0]
    );
  });

  it('retries a failed discard once', async () => {
    h.rpc.discardCapturesByKey.mockRejectedValueOnce(new Error('db detail'));
    await expect(
      revokeCaptureKeyAction({ keyId: KEY_ID, discardPending: true })
    ).resolves.toEqual({ ok: true, discarded: 3 });
    expect(h.rpc.discardCapturesByKey).toHaveBeenCalledTimes(2);
  });

  it('says the key is revoked when only the discard fails', async () => {
    h.rpc.discardCapturesByKey.mockRejectedValue(new Error('db detail'));
    await expect(
      revokeCaptureKeyAction({ keyId: KEY_ID, discardPending: true })
    ).resolves.toEqual({
      ok: false,
      message: expect.stringMatching(
        /filed at your next unlock; remove them in Spending/
      ),
    });
    expect(h.rpc.discardCapturesByKey).toHaveBeenCalledTimes(2);
  });

  it('rejects a malformed id', async () => {
    await expect(
      revokeCaptureKeyAction({ keyId: 'x', discardPending: false })
    ).resolves.toMatchObject({ ok: false });
    expectNoMutation();
  });
});

describe('pending count', () => {
  it('counts only the rows, and only for this user', async () => {
    const eq = vi.fn().mockResolvedValue({ count: 4, error: null });
    const select = vi.fn(() => ({ eq }));
    h.from.mockReturnValue({ select });
    await expect(countPendingCaptures()).resolves.toBe(4);
    expect(h.from).toHaveBeenCalledWith('expense_capture_inbox');
    expect(select).toHaveBeenCalledWith('id', { count: 'exact', head: true });
    expect(eq).toHaveBeenCalledWith('user_id', USER);
  });
});

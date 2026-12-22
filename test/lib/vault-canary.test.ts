import { encryptPayload } from '@/lib/crypto';
import {
  canaryOpens,
  checkVaultDek,
  lockStaleVaultSession,
  VAULT_CANARY,
} from '@/lib/vault-canary';
import type { SupabaseClient } from '@supabase/supabase-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const cookieDelete = vi.fn();
vi.mock('next/headers', () => ({
  cookies: async () => ({ delete: cookieDelete }),
}));

const DEK = Buffer.alloc(32, 1);
const OTHER_DEK = Buffer.alloc(32, 2);
const CANARY = encryptPayload(VAULT_CANARY, DEK);

function client(result: { data: unknown; error: unknown }): SupabaseClient {
  return {
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => result }) }),
    }),
  } as unknown as SupabaseClient;
}

beforeEach(() => cookieDelete.mockClear());

describe('vault canary', () => {
  it('opens only under the matching DEK and canary text', () => {
    expect(canaryOpens(CANARY, DEK)).toBe(true);
    expect(canaryOpens(CANARY, OTHER_DEK)).toBe(false);
    expect(canaryOpens(encryptPayload('something else', DEK), DEK)).toBe(false);
    expect(canaryOpens(encryptPayload('fynfo_vault_no', DEK), DEK)).toBe(false);
  });

  it('returns the checked canary and keeps the cookie', async () => {
    const supabase = client({
      data: { vault_check_v2: CANARY },
      error: null,
    });
    await expect(checkVaultDek(supabase, 'u', DEK)).resolves.toBe(CANARY);
    expect(cookieDelete).not.toHaveBeenCalled();
  });

  it.each([
    [
      'a stale DEK',
      { vault_check_v2: encryptPayload(VAULT_CANARY, OTHER_DEK) },
    ],
    ['a null canary', { vault_check_v2: null }],
    ['no profile row', null],
  ])('locks the session for %s', async (_label, data) => {
    await expect(
      checkVaultDek(client({ data, error: null }), 'u', DEK)
    ).rejects.toMatchObject({ code: 'VAULT_LOCKED' });
    expect(cookieDelete).toHaveBeenCalledWith('fynfo_vault_dek');
  });

  it('changes nothing when the canary cannot be read', async () => {
    const supabase = client({ data: null, error: { code: 'XX000' } });
    await expect(checkVaultDek(supabase, 'u', DEK)).rejects.toMatchObject({
      code: 'INTERNAL',
    });
    expect(cookieDelete).not.toHaveBeenCalled();
  });

  it('deletes the DEK cookie when told to lock', async () => {
    await expect(lockStaleVaultSession()).rejects.toMatchObject({
      code: 'VAULT_LOCKED',
    });
    expect(cookieDelete).toHaveBeenCalledWith('fynfo_vault_dek');
  });
});

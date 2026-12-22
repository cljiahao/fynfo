import 'server-only';

import { DecryptionError, decryptPayload } from '@/lib/crypto';
import { AppError } from '@/lib/errors';
import { logger } from '@/lib/logger';
import { VAULT_DEK_COOKIE } from '@/lib/vault-cookie';
import type { SupabaseClient } from '@supabase/supabase-js';
import crypto from 'crypto';
import { cookies } from 'next/headers';

export const VAULT_CANARY = 'fynfo_vault_ok';

// Constant-time string compare on equal-length buffers (defense-in-depth;
// GCM already authenticates the canary).
function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}

export function canaryOpens(ciphertext: string, dek: Buffer): boolean {
  try {
    return safeEqual(decryptPayload(ciphertext, dek), VAULT_CANARY);
  } catch (err) {
    if (err instanceof DecryptionError) return false;
    throw err;
  }
}

/** Ends a key session that no longer matches the vault, and reports it as locked. */
export async function lockStaleVaultSession(): Promise<never> {
  const cookieStore = await cookies();
  cookieStore.delete(VAULT_DEK_COOKIE);
  throw new AppError(
    'VAULT_LOCKED',
    'Vault is locked. Please unlock your vault.'
  );
}

/**
 * The DEK cookie outlives a vault reset made on another device, so a mutation that would persist
 * something under the DEK proves it against the current canary first. Returns that canary for the
 * RPCs that compare it again under their lock. A read failure changes nothing.
 */
export async function checkVaultDek(
  supabase: SupabaseClient,
  userId: string,
  dek: Buffer
): Promise<string> {
  const { data, error } = await supabase
    .from('users_profile')
    .select('vault_check_v2')
    .eq('id', userId)
    .maybeSingle();
  if (error) {
    logger.error({ code: error.code }, 'failed to read vault canary');
    throw new AppError('INTERNAL', 'Vault unavailable');
  }
  const canary: unknown = data?.vault_check_v2;
  if (typeof canary !== 'string' || !canaryOpens(canary, dek)) {
    return lockStaleVaultSession();
  }
  return canary;
}

'use server';

import {
  createCaptureKey,
  discardCapturesByKey,
  revokeCaptureKey,
} from '@/integrations/services/capture-rpc';
import { createSupabaseServerClient } from '@/integrations/services/supabase';
import { requireUserId } from '@/lib/auth-guard';
import { hashCaptureKey } from '@/lib/capture-ingest';
import {
  checkCaptureKeypair,
  ensureCaptureKeypair,
} from '@/lib/capture-keypair';
import { AppError } from '@/lib/errors';
import { getVaultDekSession } from '@/lib/keystore';
import { logger } from '@/lib/logger';
import { checkVaultDek, lockStaleVaultSession } from '@/lib/vault-canary';
import { randomBytes } from 'node:crypto';
import {
  MAX_ACTIVE_CAPTURE_KEYS,
  revokeCaptureKeyInputSchema,
  type CaptureKeySummary,
  type CreateCaptureKeyResult,
  type RevokeCaptureKeyResult,
} from '../schemas/capture-keys-schemas';

const GENERIC_FAILURE = 'Something went wrong. Please try again.';
const LOCKED_MESSAGE = 'Vault is locked. Please unlock your vault.';
const LIMIT_MESSAGE = `You can have ${MAX_ACTIVE_CAPTURE_KEYS} active keys. Revoke one first.`;
const DISCARD_FAILED_MESSAGE =
  'Key revoked, but its unfiled taps could not be removed. They will be filed at your next unlock; remove them in Spending.';

// Constitution §2.3: identity first, then the vault session, before any DB access.
async function requireOwner(): Promise<{ userId: string; dek: Buffer }> {
  const userId = await requireUserId();
  const dek = await getVaultDekSession(userId);
  if (!dek) throw new AppError('VAULT_LOCKED', LOCKED_MESSAGE);
  return { userId, dek };
}

function failureMessage(label: string, error: unknown): string {
  if (error instanceof AppError && error.code === 'VAULT_LOCKED') {
    return LOCKED_MESSAGE;
  }
  logger.error({ label, err: error }, 'capture key action failed');
  return GENERIC_FAILURE;
}

export async function listCaptureKeys(): Promise<CaptureKeySummary[]> {
  const { userId } = await requireOwner();
  const supabase = await createSupabaseServerClient();
  // key_hash is not selectable, so the columns are named.
  const { data, error } = await supabase
    .from('expense_capture_keys')
    .select('id, created_at, last_used_at')
    .eq('user_id', userId)
    .is('revoked_at', null)
    .order('created_at', { ascending: true });
  if (error) {
    logger.error({ code: error.code }, 'failed to list capture keys');
    throw new Error(GENERIC_FAILURE);
  }
  return (data ?? []).map((row) => ({
    id: String(row.id),
    createdAt: String(row.created_at),
    lastUsedAt: row.last_used_at === null ? null : String(row.last_used_at),
  }));
}

/** Unfiled taps, held or not, which a backup does not carry. */
export async function countPendingCaptures(): Promise<number> {
  const { userId } = await requireOwner();
  const supabase = await createSupabaseServerClient();
  const { count, error } = await supabase
    .from('expense_capture_inbox')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId);
  if (error) {
    logger.error({ code: error.code }, 'failed to count pending captures');
    throw new Error(GENERIC_FAILURE);
  }
  return count ?? 0;
}

export async function createCaptureKeyAction(): Promise<CreateCaptureKeyResult> {
  let reset = false;
  try {
    const { userId, dek } = await requireOwner();
    const supabase = await createSupabaseServerClient();
    const vaultCheck = await checkVaultDek(supabase, userId, dek);
    // Checked on its own first so a reset is reported even when what follows fails.
    const check = await checkCaptureKeypair(supabase, userId, dek);
    reset = check.status === 'reset';
    const ensured = await ensureCaptureKeypair(
      supabase,
      userId,
      dek,
      vaultCheck
    );
    reset ||= ensured.reset;

    const secret = `fynfo_cap_${randomBytes(32).toString('base64url')}`;
    const keyHash = hashCaptureKey(secret);
    const created = await createCaptureKey(userId, keyHash, vaultCheck);
    if (created.status === 'created') {
      return { ok: true, keyId: created.keyId, secret, reset };
    }
    if (created.status === 'stale') await lockStaleVaultSession();
    const message =
      created.status === 'limit' ? LIMIT_MESSAGE : GENERIC_FAILURE;
    return { ok: false, message, reset };
  } catch (error) {
    return { ok: false, message: failureMessage('create', error), reset };
  }
}

export async function revokeCaptureKeyAction(
  input: unknown
): Promise<RevokeCaptureKeyResult> {
  let revoked = false;
  try {
    const { userId, dek } = await requireOwner();
    const parsed = revokeCaptureKeyInputSchema.safeParse(input);
    if (!parsed.success) return { ok: false, message: GENERIC_FAILURE };
    const supabase = await createSupabaseServerClient();
    await checkVaultDek(supabase, userId, dek);

    // Revoke first so the key cannot add entries after the discard.
    await revokeCaptureKey(userId, parsed.data.keyId);
    revoked = true;
    const discard = () => discardCapturesByKey(userId, parsed.data.keyId);
    // The revoked key leaves the list, so the owner cannot ask for the discard again.
    const discarded = parsed.data.discardPending
      ? await discard().catch(discard)
      : 0;
    return { ok: true, discarded };
  } catch (error) {
    const message = failureMessage('revoke', error);
    return { ok: false, message: revoked ? DISCARD_FAILED_MESSAGE : message };
  }
}

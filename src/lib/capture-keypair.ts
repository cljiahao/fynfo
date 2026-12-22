import 'server-only';

import {
  createCaptureKeypair,
  resetCaptureKeypair,
} from '@/integrations/services/capture-rpc';
import { CAPTURE_KEY_WRAP_LABEL, KEY_LEN_BYTES } from '@/lib/crypto-constants';
import { AppError } from '@/lib/errors';
import { logger } from '@/lib/logger';
import {
  generateJournalKeyPair,
  publicKeyFromPrivate,
  SealedBoxError,
} from '@/lib/sealed-box';
import { checkVaultDek, lockStaleVaultSession } from '@/lib/vault-canary';
import type { SupabaseClient } from '@supabase/supabase-js';
import crypto from 'node:crypto';

const NONCE_LENGTH = 12;
const TAG_LENGTH = 16;
const WRAPPED_LENGTH = NONCE_LENGTH + KEY_LEN_BYTES + TAG_LENGTH;

// The label and user id keep any other DEK ciphertext, such as a merchant name an attacker sent
// as a tap, from being accepted as a wrapped private key.
function wrapAad(userId: string): Buffer {
  return Buffer.from(`${CAPTURE_KEY_WRAP_LABEL}:${userId}`, 'utf8');
}

export function wrapCapturePrivateKey(
  privateKey: Uint8Array,
  dek: Buffer,
  userId: string
): string {
  if (privateKey.length !== KEY_LEN_BYTES) {
    throw new SealedBoxError('invalid key');
  }
  const nonce = crypto.randomBytes(NONCE_LENGTH);
  const cipher = crypto.createCipheriv('aes-256-gcm', dek, nonce, {
    authTagLength: TAG_LENGTH,
  });
  cipher.setAAD(wrapAad(userId));
  return Buffer.concat([
    nonce,
    cipher.update(privateKey),
    cipher.final(),
    cipher.getAuthTag(),
  ]).toString('base64url');
}

export function unwrapCapturePrivateKey(
  wrapped: string,
  dek: Buffer,
  userId: string
): Buffer {
  try {
    const raw = Buffer.from(wrapped, 'base64url');
    if (raw.length !== WRAPPED_LENGTH) throw new SealedBoxError('invalid key');
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      dek,
      raw.subarray(0, NONCE_LENGTH),
      { authTagLength: TAG_LENGTH }
    );
    decipher.setAAD(wrapAad(userId));
    decipher.setAuthTag(raw.subarray(raw.length - TAG_LENGTH));
    return Buffer.concat([
      decipher.update(raw.subarray(NONCE_LENGTH, raw.length - TAG_LENGTH)),
      decipher.final(),
    ]);
  } catch {
    throw new SealedBoxError('invalid key');
  }
}

export type CaptureKeypairCheck =
  | { status: 'none' }
  | { status: 'reset' }
  | { status: 'ok'; publicKey: Buffer; privateKey: Buffer };

function unavailable(): never {
  throw new AppError('INTERNAL', 'Capture unavailable');
}

/**
 * Key-swap check: the stored public key must be the one the wrapped private key derives. A
 * failure resets capture (keypair and inbox deleted, keys revoked) only after the DEK proves
 * itself, since a stale DEK fails to unwrap too. `reset` means the owner must be warned.
 */
export async function checkCaptureKeypair(
  supabase: SupabaseClient,
  userId: string,
  dek: Buffer
): Promise<CaptureKeypairCheck> {
  const { data, error } = await supabase
    .from('expense_capture_keypairs')
    .select('public_key, wrapped_private_key')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) {
    logger.error({ code: error.code }, 'failed to read capture keypair');
    unavailable();
  }
  if (!data) return { status: 'none' };

  const storedPublicKey = String(data.public_key);
  try {
    const privateKey = unwrapCapturePrivateKey(
      String(data.wrapped_private_key),
      dek,
      userId
    );
    const publicKey = publicKeyFromPrivate(privateKey);
    if (publicKey.toString('base64') === storedPublicKey) {
      return { status: 'ok', publicKey, privateKey };
    }
  } catch (err) {
    if (!(err instanceof SealedBoxError)) throw err;
  }

  await checkVaultDek(supabase, userId, dek);
  // False means the stored key changed since it was read; the next run checks the new one.
  if (!(await resetCaptureKeypair(userId, storedPublicKey))) unavailable();
  logger.warn('capture keypair failed its check and was reset');
  return { status: 'reset' };
}

/**
 * Returns a checked keypair, creating one when there is none. `vaultCheck` is the canary
 * `checkVaultDek` returned in this action call. `reset` is true when an existing keypair failed
 * the check and was replaced.
 */
export async function ensureCaptureKeypair(
  supabase: SupabaseClient,
  userId: string,
  dek: Buffer,
  vaultCheck: string
): Promise<{ publicKey: Buffer; reset: boolean }> {
  const before = await checkCaptureKeypair(supabase, userId, dek);
  if (before.status === 'ok') {
    return { publicKey: before.publicKey, reset: false };
  }

  const pair = generateJournalKeyPair();
  const created = await createCaptureKeypair(
    userId,
    pair.publicKey.toString('base64'),
    wrapCapturePrivateKey(pair.privateKey, dek, userId),
    vaultCheck
  );
  if (created === 'stale') await lockStaleVaultSession();

  // Re-read: a concurrent create may have won.
  const after = await checkCaptureKeypair(supabase, userId, dek);
  if (after.status !== 'ok') unavailable();
  return { publicKey: after.publicKey, reset: before.status === 'reset' };
}

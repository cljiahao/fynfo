'use server';

import { requireActionContext } from '@/lib/action-guard';
import { decryptPayload, encryptPayload } from '@/lib/crypto';
import { AppError, throwIfSupabaseError } from '@/lib/errors';
import { withDeadline } from '@/lib/with-deadline';
import { z } from 'zod';
import {
  MERCHANT_RULE_LIMITS,
  MERCHANT_RULEBOOK_READ_TIMEOUT_MS,
} from '../constants';
import { toCurrentRulebook, upgradeRulebook } from '../lib/upgrade-rulebook';
import {
  rulebookRevisionSchema,
  saveRulebookSchema,
  storedRulebookSchema,
} from '../schemas';
import type { MerchantRulebook, SaveRulebookOutcome } from '../types';

const stored = z.strictObject({
  id: z.uuid(),
  revision: rulebookRevisionSchema,
  payload: z.string().min(1).max(MERCHANT_RULE_LIMITS.ciphertextBytes),
});

export async function getMerchantRulebook(): Promise<MerchantRulebook | null> {
  return withDeadline(readRulebook(), MERCHANT_RULEBOOK_READ_TIMEOUT_MS);
}

async function readRulebook(): Promise<MerchantRulebook | null> {
  const { userId, dek, supabase } = await requireActionContext();
  const { data, error } = await supabase
    .from('personal_merchant_rulebooks')
    .select('id,revision::text,payload')
    .eq('user_id', userId)
    .maybeSingle();
  throwIfSupabaseError(error, 'merchant rule read');
  if (data === null) return null;
  try {
    const row = stored.parse(data);
    const plaintext = decryptPayload(row.payload, dek);
    if (
      Buffer.byteLength(plaintext, 'utf8') > MERCHANT_RULE_LIMITS.payloadBytes
    )
      throw new Error();
    const payload = storedRulebookSchema.parse(JSON.parse(plaintext));
    return {
      id: row.id,
      revision: row.revision,
      version: payload.schemaVersion,
      payload: toCurrentRulebook(payload),
    };
  } catch {
    throw new AppError(
      'VALIDATION',
      'Merchant rules could not be read. Try loading again.'
    );
  }
}

export async function saveMerchantRulebook(
  input: unknown
): Promise<SaveRulebookOutcome> {
  const parsed = saveRulebookSchema.safeParse(input);
  if (!parsed.success) return { status: 'not_saved' };
  let sent = false;
  try {
    const { dek, supabase } = await requireActionContext();
    const value = parsed.data;
    // Upgrading drops a `true` opt-in, which is never stored.
    const ciphertext = encryptPayload(
      JSON.stringify(upgradeRulebook(value.payload)),
      dek
    );
    if (
      Buffer.byteLength(ciphertext, 'utf8') >
      MERCHANT_RULE_LIMITS.ciphertextBytes
    )
      return { status: 'not_saved' };
    sent = true;
    const { data, error } = await supabase.rpc(
      'compare_save_personal_merchant_rulebook',
      {
        p_id: value.id,
        p_expected_revision: value.expectedRevision,
        p_payload: ciphertext,
      }
    );
    if (error) return { status: 'unconfirmed' };
    const result = z
      .array(
        z.strictObject({
          status: z.enum(['SAVED', 'CONFLICT']),
          revision: rulebookRevisionSchema.nullable(),
        })
      )
      .length(1)
      .safeParse(data);
    if (!result.success) return { status: 'unconfirmed' };
    const row = result.data[0];
    if (row.status === 'CONFLICT') return { status: 'conflict' };
    if (row.revision !== String(BigInt(value.expectedRevision) + BigInt(1)))
      return { status: 'unconfirmed' };
    return { status: 'saved', revision: row.revision };
  } catch {
    return { status: sent ? 'unconfirmed' : 'not_saved' };
  }
}

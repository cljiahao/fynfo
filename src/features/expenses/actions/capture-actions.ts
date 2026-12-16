'use server';

import { requireActionContext } from '@/lib/action-guard';
import { encryptPayload } from '@/lib/crypto';
import { logger } from '@/lib/logger';
import { randomUUID } from 'crypto';
import {
  captureInputSchema,
  type CaptureOutcome,
  type ExpenseCaptureMarker,
} from '../lib/capture';
import { deriveCaptureId } from '../lib/capture-id';

/**
 * Plain insert, never the upsert RPC: a repeated capture must not overwrite an
 * expense the owner has since edited.
 */
export async function captureExpense(input: unknown): Promise<CaptureOutcome> {
  const parsed = captureInputSchema.safeParse(input);
  if (!parsed.success) return { status: 'invalid' };
  const value = parsed.data;
  try {
    const { userId, dek, supabase } = await requireActionContext();
    const id = value.saveAsNew
      ? randomUUID()
      : deriveCaptureId(dek, {
          amountCents: value.amountCents,
          merchant: value.merchant,
          card: value.card,
          at: value.at,
        });
    const marker: ExpenseCaptureMarker = {
      v: 1,
      card: value.card,
      at: value.at,
      sgd: value.sgd,
    };
    const [item, info, amount, capture] = await Promise.all([
      encryptPayload(value.merchant, dek),
      encryptPayload('', dek),
      encryptPayload(String(value.amountCents / 100), dek),
      encryptPayload(JSON.stringify(marker), dek),
    ]);
    const { error } = await supabase.from('expense_records').insert({
      id,
      user_id: userId,
      date: `${value.at.slice(0, 10)}T00:00:00.000Z`,
      type: value.type,
      item,
      info,
      amount,
      split_type: 'self',
      capture,
    });
    if (!error) return { status: 'saved', id };
    if (error.code === '23505') return { status: 'duplicate' };
    logger.error({ code: error.code }, 'expense capture insert failed');
    return { status: 'unavailable' };
  } catch {
    logger.error('expense capture unavailable');
    return { status: 'unavailable' };
  }
}

'use server';

import { requireActionContext } from '@/lib/action-guard';
import { decryptPayload, encryptPayload } from '@/lib/crypto';
import { AppError, throwIfSupabaseError } from '@/lib/errors';
import { logger } from '@/lib/logger';
import { parseOrThrow } from '@/lib/validation/parse-or-throw';
import { cardMapSchema, type CardMapEntry } from '../lib/card-map';

export async function getCardMap(): Promise<CardMapEntry[]> {
  const { userId, dek, supabase } = await requireActionContext();
  const { data, error } = await supabase
    .from('expense_card_map')
    .select('payload')
    .eq('user_id', userId)
    .maybeSingle();
  throwIfSupabaseError(error, 'card map read');
  if (!data) return [];
  try {
    const decoded: unknown = JSON.parse(
      decryptPayload((data as { payload: string }).payload, dek)
    );
    return parseOrThrow(cardMapSchema, decoded, 'card-map.stored');
  } catch (error) {
    logger.error(
      { context: 'card map decode', name: (error as Error).name },
      'card map unreadable'
    );
    throw new AppError('DB_ERROR', 'card map read failed');
  }
}

export async function saveCardMap(input: CardMapEntry[]): Promise<void> {
  const { userId, dek, supabase } = await requireActionContext();
  const entries = parseOrThrow(cardMapSchema, input, 'card-map.save');
  const { error } = await supabase.from('expense_card_map').upsert(
    {
      user_id: userId,
      payload: encryptPayload(JSON.stringify(entries), dek),
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id' }
  );
  throwIfSupabaseError(error, 'card map save');
}

'use server';

import { requireActionContext } from '@/lib/action-guard';
import { encryptPayload } from '@/lib/crypto';
import { logger } from '@/lib/logger';
import { randomUUID } from 'crypto';
import { parseExportJson } from '../lib/export-validation';
import {
  buildRestorePayload,
  type RestorePayloadCounts,
} from '../lib/restore-payload';

export type RestoreOutcome =
  | {
      status: 'restored';
      counts: RestorePayloadCounts;
      cardMapFailed?: true;
    }
  | { status: 'not_empty' }
  | { status: 'locked' }
  | { status: 'invalid' }
  | { status: 'failed' };

// Postgres object_not_in_prerequisite_state, raised by the RPC when any
// personal rows already exist.
const NOT_EMPTY_CODE = '55000';

/**
 * Restores a validated backup into an empty personal vault in one transaction.
 * The browser sends plaintext rows over the existing action channel; they are
 * encrypted here with the session DEK before the single RPC call.
 */
export async function restorePersonalData(
  input: unknown
): Promise<RestoreOutcome> {
  let content: string | undefined;
  try {
    content = JSON.stringify(input);
  } catch {
    return { status: 'invalid' };
  }
  const parsed = parseExportJson(content ?? '');
  if (!parsed.ok) return { status: 'invalid' };

  let context: Awaited<ReturnType<typeof requireActionContext>>;
  try {
    context = await requireActionContext();
  } catch {
    return { status: 'locked' };
  }

  try {
    const { payload, counts, cardMapPayload } = buildRestorePayload(
      parsed.envelope,
      {
        encrypt: (plain) => encryptPayload(plain, context.dek),
        newId: randomUUID,
      }
    );
    const { error } = await context.supabase.rpc('restore_personal_data', {
      p_payload: payload,
    });
    if (error) {
      logger.error({ context: 'restore', code: error.code }, 'restore failed');
      return { status: error.code === NOT_EMPTY_CODE ? 'not_empty' : 'failed' };
    }
    if (cardMapPayload) {
      // The card map is a separate table the RPC does not cover; losing it
      // must not report the whole restore as failed.
      const { error: mapError } = await context.supabase
        .from('expense_card_map')
        .upsert(
          {
            user_id: context.userId,
            payload: cardMapPayload,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'user_id' }
        );
      if (mapError) {
        logger.error(
          { context: 'restore', code: mapError.code },
          'card map restore failed'
        );
        return { status: 'restored', counts, cardMapFailed: true };
      }
    }
    return { status: 'restored', counts };
  } catch {
    logger.error({ context: 'restore' }, 'restore failed');
    return { status: 'failed' };
  }
}

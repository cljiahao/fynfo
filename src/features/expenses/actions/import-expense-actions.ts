'use server';

import { consumeRateLimit } from '@/integrations/services/security-rpc';
import { requireActionContext } from '@/lib/action-guard';
import { encryptPayload } from '@/lib/crypto';
import { logger } from '@/lib/logger';
import { withDeadline } from '@/lib/with-deadline';
import { randomUUID } from 'crypto';
import { z } from 'zod';
import {
  IMPORT_SAVE_GROUP_SIZE,
  IMPORT_SAVE_MAX_BYTES,
  IMPORT_SERVER_STEP_TIMEOUT_MS,
} from '../constants';
import {
  importedExpenseSchema,
  importedExpenseValues,
  sameImportedValues,
  type ImportExpenseOutcome,
} from '../lib/import-expense';
import { sameExpenseValues } from '../lib/reuse-draft';
import { getExpenses } from './expense-actions';

const IMPORT_RATE_LIMIT_MAX = 30;
const IMPORT_RATE_LIMIT_WINDOW_SECONDS = 60;

/** Fails closed: an unavailable limiter refuses the save like an exhausted one. */
async function importRateLimitRefusal(
  userId: string
): Promise<'rate_limited' | 'unavailable' | null> {
  try {
    const allowed = await withDeadline(
      consumeRateLimit(
        `statement_import:${userId}`,
        IMPORT_RATE_LIMIT_MAX,
        IMPORT_RATE_LIMIT_WINDOW_SECONDS
      ),
      IMPORT_SERVER_STEP_TIMEOUT_MS
    );
    return allowed ? null : 'rate_limited';
  } catch {
    logger.error('statement import rate limiter unavailable');
    return 'unavailable';
  }
}

/** Insert-only: unknown outcomes never overwrite a subsequently edited expense. */
export async function insertImportedExpense(
  input: unknown
): Promise<ImportExpenseOutcome> {
  const parsed = importedExpenseSchema.safeParse(input);
  if (!parsed.success) return { id: '', status: 'not_saved' };
  const value = importedExpenseValues(parsed.data);
  if (value.splitType !== 'self') return { id: value.id, status: 'not_saved' };
  let sent = false;
  try {
    const { userId, dek, supabase } = await requireActionContext();
    const [item, info, amount, kind] = await Promise.all([
      encryptPayload(value.item, dek),
      encryptPayload(value.info, dek),
      encryptPayload(String(value.amount), dek),
      value.kind ? encryptPayload(value.kind, dek) : null,
    ]);
    sent = true;
    const { error } = await supabase.from('expense_records').insert({
      id: value.id,
      user_id: userId,
      date: `${value.date}T00:00:00.000Z`,
      type: value.type,
      item,
      info,
      amount,
      split_type: 'self',
      ...(kind ? { kind } : {}),
    });
    if (!error) return { id: value.id, status: 'confirmed' };
    if (error.code === '23505') {
      const saved = (await getExpenses()).find((row) => row.id === value.id);
      return {
        id: value.id,
        status: !saved
          ? 'unconfirmed'
          : sameExpenseValues(saved, value)
            ? 'confirmed'
            : 'conflict',
      };
    }
    // These SQLSTATE errors reject the insert transaction; gateway/timeout errors
    // do not establish rollback and must remain unconfirmed.
    return {
      id: value.id,
      status: ['23502', '23503', '23514', '42501'].includes(error.code ?? '')
        ? 'not_saved'
        : 'unconfirmed',
    };
  } catch {
    return { id: value.id, status: sent ? 'unconfirmed' : 'not_saved' };
  }
}

/** One insert transaction per bounded group; never update an existing identity. */
export async function insertImportedExpenses(
  input: unknown
): Promise<ImportExpenseOutcome[]> {
  const parsed = z
    .array(importedExpenseSchema)
    .min(1)
    .max(IMPORT_SAVE_GROUP_SIZE)
    .refine((rows) => new Set(rows.map((row) => row.id)).size === rows.length)
    .refine(
      (rows) =>
        new TextEncoder().encode(JSON.stringify(rows)).length <=
        IMPORT_SAVE_MAX_BYTES
    )
    .safeParse(input);
  if (!parsed.success) return [];
  const values = parsed.data.map(importedExpenseValues);
  let sent = false;
  try {
    const { userId, dek, supabase } = await withDeadline(
      requireActionContext(),
      IMPORT_SERVER_STEP_TIMEOUT_MS
    );
    const refusal = await importRateLimitRefusal(userId);
    if (refusal)
      return values.map(({ id }) => ({
        id,
        status: 'not_saved',
        reason: refusal,
      }));
    const records = await Promise.all(
      values.map(async (value) => {
        const [item, info, amount, kind] = await Promise.all([
          encryptPayload(value.item, dek),
          encryptPayload(value.info, dek),
          encryptPayload(String(value.amount), dek),
          value.kind ? encryptPayload(value.kind, dek) : null,
        ]);
        return {
          id: value.id,
          user_id: userId,
          date: `${value.date}T00:00:00.000Z`,
          type: value.type,
          item,
          info,
          amount,
          split_type: value.splitType,
          ...(kind ? { kind } : {}),
        };
      })
    );
    const splits = values.flatMap((value) =>
      value.splits.map((split) => ({
        id: randomUUID(),
        expense_id: value.id,
        person: split.person,
        amount: encryptPayload(String(split.amount), dek),
        settled: split.settled,
      }))
    );
    sent = true;
    // Splits need the insert-only RPC so a record never lands without them.
    const { error } = await withDeadline(
      splits.length
        ? supabase.rpc('insert_imported_expenses', {
            p_records: records.map(({ user_id: _owner, ...record }) => record),
            p_splits: splits,
          })
        : supabase.from('expense_records').insert(records),
      IMPORT_SERVER_STEP_TIMEOUT_MS
    );
    if (!error) return values.map(({ id }) => ({ id, status: 'confirmed' }));
    if (error.code === '23505') {
      // PostgreSQL rejected the entire insert, so absent IDs were not written.
      const saved = await withDeadline(
        getExpenses(),
        IMPORT_SERVER_STEP_TIMEOUT_MS
      );
      return values.map((value) => {
        const record = saved.find((row) => row.id === value.id);
        return {
          id: value.id,
          status: !record
            ? 'not_saved'
            : sameImportedValues(record, value)
              ? 'confirmed'
              : 'conflict',
        };
      });
    }
    // PGRST202: the RPC is not deployed yet, so nothing was written.
    const rejected = [
      '23502',
      '23503',
      '23514',
      '42501',
      '22023',
      'PGRST202',
    ].includes(error.code ?? '');
    return values.map(({ id }) =>
      rejected
        ? { id, status: 'not_saved', reason: 'rejected' }
        : { id, status: 'unconfirmed' }
    );
  } catch {
    return values.map(({ id }) =>
      sent
        ? { id, status: 'unconfirmed' }
        : { id, status: 'not_saved', reason: 'access' }
    );
  }
}

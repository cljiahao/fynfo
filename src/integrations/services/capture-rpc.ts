import 'server-only';

import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';

// EXECUTE on every one of these is granted to service_role only (migration
// 20261223000223_expense_capture_inbox.sql), so this file is the single place that holds that
// credential for background capture. Callers of the user-scoped wrappers pass the id of the
// verified session, after the vault DEK check.
type CaptureRpc =
  | 'capture_authenticate'
  | 'capture_ingest'
  | 'capture_create_keypair'
  | 'capture_create_key'
  | 'capture_revoke_key'
  | 'capture_discard'
  | 'capture_discard_by_key'
  | 'capture_hold'
  | 'capture_file'
  | 'capture_reset_keypair';

export type CaptureHoldReason =
  | 'needs-amount'
  | 'possible-duplicate'
  | 'unreadable';

/** An expense ready to store: every text field but the id and type is sealed under the DEK. */
export type CaptureExpenseRow = {
  id: string;
  date: string;
  type: string;
  item: string;
  info: string;
  amount: string;
  capture: string;
};

const AUTHENTICATED_ROWS = z.array(
  z.object({ key_id: z.uuid(), public_key: z.string() })
);
const INGEST_RESULT = z.enum(['stored', 'full', 'revoked']);
const KEYPAIR_RESULT = z.enum(['created', 'exists', 'stale']);
const KEY_ROWS = z.tuple([
  z.discriminatedUnion('status', [
    z.object({ status: z.literal('created'), key_id: z.uuid() }),
    z.object({ status: z.enum(['limit', 'stale', 'no-keypair']) }),
  ]),
]);
const FILE_RESULT = z.enum(['filed', 'duplicate', 'held', 'gone']);
const FLAG = z.boolean();
const COUNT = z.number().int().nonnegative();

function unavailable(): never {
  throw new Error('Capture service unavailable');
}

async function callRpc<T>(
  name: CaptureRpc,
  parameters: Record<string, string | boolean>,
  schema: z.ZodType<T>
): Promise<T> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!url || !secret) unavailable();
  try {
    // This credential bypasses RLS; keep the raw client private to this module.
    const client = createClient(url, secret, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
      global: {
        fetch: (input, init) =>
          fetch(input, {
            ...init,
            signal: init?.signal
              ? AbortSignal.any([init.signal, AbortSignal.timeout(10_000)])
              : AbortSignal.timeout(10_000),
          }),
      },
    });
    const { data, error } = await client.rpc(name, parameters);
    if (error) unavailable();
    const parsed = schema.safeParse(data);
    if (!parsed.success) unavailable();
    return parsed.data;
  } catch {
    unavailable();
  }
}

/** Null for an unknown or revoked key; the two are deliberately indistinguishable. */
export async function authenticateCaptureKey(
  keyHash: string
): Promise<{ keyId: string; publicKey: string } | null> {
  const [row] = await callRpc(
    'capture_authenticate',
    { p_key_hash: keyHash },
    AUTHENTICATED_ROWS
  );
  return row ? { keyId: row.key_id, publicKey: row.public_key } : null;
}

export function ingestCapture(entry: {
  keyId: string;
  dedupeTag: string;
  sealed: string;
}): Promise<'stored' | 'full' | 'revoked'> {
  return callRpc(
    'capture_ingest',
    {
      p_key_id: entry.keyId,
      p_dedupe_tag: entry.dedupeTag,
      p_sealed: entry.sealed,
    },
    INGEST_RESULT
  );
}

export function createCaptureKeypair(
  userId: string,
  publicKey: string,
  wrappedPrivateKey: string,
  vaultCheck: string
): Promise<'created' | 'exists' | 'stale'> {
  return callRpc(
    'capture_create_keypair',
    {
      p_user_id: userId,
      p_public_key: publicKey,
      p_wrapped_private_key: wrappedPrivateKey,
      p_vault_check: vaultCheck,
    },
    KEYPAIR_RESULT
  );
}

export async function createCaptureKey(
  userId: string,
  keyHash: string,
  vaultCheck: string
): Promise<
  | { status: 'created'; keyId: string }
  | { status: 'limit' | 'stale' | 'no-keypair' }
> {
  const [row] = await callRpc(
    'capture_create_key',
    { p_user_id: userId, p_key_hash: keyHash, p_vault_check: vaultCheck },
    KEY_ROWS
  );
  return row.status === 'created'
    ? { status: 'created', keyId: row.key_id }
    : { status: row.status };
}

/** False when the key is not the user's or was already revoked. */
export function revokeCaptureKey(
  userId: string,
  keyId: string
): Promise<boolean> {
  return callRpc(
    'capture_revoke_key',
    { p_user_id: userId, p_key_id: keyId },
    FLAG
  );
}

export function discardCapture(
  userId: string,
  inboxId: string
): Promise<boolean> {
  return callRpc(
    'capture_discard',
    { p_user_id: userId, p_inbox_id: inboxId },
    FLAG
  );
}

/** Returns how many pending entries were removed. */
export function discardCapturesByKey(
  userId: string,
  keyId: string
): Promise<number> {
  return callRpc(
    'capture_discard_by_key',
    { p_user_id: userId, p_key_id: keyId },
    COUNT
  );
}

export function holdCapture(
  userId: string,
  inboxId: string,
  reason: CaptureHoldReason
): Promise<boolean> {
  return callRpc(
    'capture_hold',
    { p_user_id: userId, p_inbox_id: inboxId, p_reason: reason },
    FLAG
  );
}

/**
 * `duplicate` keeps the row, held; `held` means the row is held and `allowHeld` was not set;
 * `gone` means another run already removed it.
 */
export function fileCapture(
  userId: string,
  inboxId: string,
  expense: CaptureExpenseRow,
  { allowHeld }: { allowHeld: boolean }
): Promise<'filed' | 'duplicate' | 'held' | 'gone'> {
  return callRpc(
    'capture_file',
    {
      p_user_id: userId,
      p_inbox_id: inboxId,
      p_allow_held: allowHeld,
      p_expense_id: expense.id,
      p_date: expense.date,
      p_type: expense.type,
      p_item: expense.item,
      p_info: expense.info,
      p_amount: expense.amount,
      p_capture: expense.capture,
    },
    FILE_RESULT
  );
}

export function resetCaptureKeypair(
  userId: string,
  checkedPublicKey: string
): Promise<boolean> {
  return callRpc(
    'capture_reset_keypair',
    { p_user_id: userId, p_public_key: checkedPublicKey },
    FLAG
  );
}

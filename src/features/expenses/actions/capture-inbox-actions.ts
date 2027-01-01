'use server';

import type { MerchantRulebook } from '@/features/merchant-rules';
import {
  discardCapture,
  fileCapture,
  holdCapture,
} from '@/integrations/services/capture-rpc';
import { requireActionContext } from '@/lib/action-guard';
import { captureAmountSchema } from '@/lib/capture-fields';
import {
  capturePayloadSchema,
  type CapturePayload,
} from '@/lib/capture-ingest';
import { checkCaptureKeypair } from '@/lib/capture-keypair';
import { encryptPayload } from '@/lib/crypto';
import { AppError } from '@/lib/errors';
import { logger } from '@/lib/logger';
import { open } from '@/lib/sealed-box';
import { parseOrThrow } from '@/lib/validation/parse-or-throw';
import { checkVaultDek } from '@/lib/vault-canary';
import type { SupabaseClient } from '@supabase/supabase-js';
import { randomUUID } from 'crypto';
import { z } from 'zod';
// Deep import: the barrel also exports client components.
import { getMerchantRulebook } from '../../merchant-rules/actions/rulebook-actions';
import { CAPTURE_HISTORY_TIMEOUT_MS } from '../constants';
import { deriveCaptureId } from '../lib/capture-id';
import {
  isPossibleDuplicate,
  type CaptureFiledEntry,
  type CaptureHeldEntry,
  type CaptureHeldReason,
} from '../lib/capture-inbox';
import { resolveCategory } from '../lib/category';
import { tapCategory } from '../lib/tap-category';
import type { ExpenseData } from '../types';
import { getExpenses } from './expense-actions';

const BATCH_SIZE = 50;
const INBOX_PAGE_SIZE = 500;

export interface CaptureInboxResult {
  /** True when capture failed its key check and was reset; the owner must be told. */
  reset: boolean;
  filed: CaptureFiledEntry[];
  newlyHeld: number;
  held: CaptureHeldEntry[];
  hasMore: boolean;
  /** The run stopped early; unfiled rows stay for the next one. */
  failed: boolean;
}

export type CaptureAddOutcome =
  | { status: 'filed'; entry: CaptureFiledEntry }
  | {
      status: 'duplicate' | 'gone' | 'reset' | 'needs-amount' | 'unreadable';
    };

type InboxRow = {
  id: string;
  sealed: string;
  held_reason: CaptureHeldReason | null;
};

const INBOX_ID = z.uuid();
const SGD_AMOUNT = captureAmountSchema.optional();

const idle: CaptureInboxResult = {
  reset: false,
  filed: [],
  newlyHeld: 0,
  held: [],
  hasMore: false,
  failed: false,
};

async function readInbox(
  supabase: SupabaseClient,
  userId: string,
  inboxId?: string
): Promise<InboxRow[]> {
  // Keyed by id: a row added or removed mid-read shifts pages and can repeat one.
  const rows = new Map<string, InboxRow>();
  let offset = 0;
  for (;;) {
    let query = supabase
      .from('expense_capture_inbox')
      .select('id, sealed, held_reason')
      .eq('user_id', userId);
    if (inboxId) query = query.eq('id', inboxId);
    const { data, error } = await query
      .order('received_at', { ascending: true })
      .order('id', { ascending: true })
      .range(offset, offset + INBOX_PAGE_SIZE - 1);
    if (error) {
      logger.error({ code: error.code }, 'failed to read capture inbox');
      throw new AppError('INTERNAL', 'Capture unavailable');
    }
    const page = (data ?? []) as InboxRow[];
    for (const row of page) rows.set(row.id, row);
    // The server may cap a page below the size asked for, so only an empty one ends the read.
    if (inboxId || page.length === 0) return [...rows.values()];
    offset += page.length;
  }
}

function readPayload(
  privateKey: Buffer,
  sealed: string
): CapturePayload | null {
  try {
    const json: unknown = JSON.parse(open(privateKey, sealed).toString('utf8'));
    const parsed = capturePayloadSchema.safeParse(json);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function heldEntry(
  id: string,
  reason: CaptureHeldReason,
  payload: CapturePayload | null
): CaptureHeldEntry {
  if (!payload) return { id, reason: 'unreadable' };
  const { merchant, amountCents, cur, at } = payload;
  return {
    id,
    reason,
    tap: { merchant, amountCents, currency: cur, at },
  };
}

/**
 * Rules only refine the category: filing goes on without them. `undefined`
 * means the read failed, which unlike `null` (none saved) leaves the owner's
 * choices unknown.
 */
async function readRulebook(): Promise<MerchantRulebook | null | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      getMerchantRulebook(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(reject, CAPTURE_HISTORY_TIMEOUT_MS);
      }),
    ]);
  } catch {
    logger.warn('merchant rules unavailable for capture filing');
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

/** Builds the sealed row, files it and returns the outcome with the plaintext it stored. */
async function fileTap(
  context: { userId: string; dek: Buffer },
  inboxId: string,
  payload: CapturePayload,
  options: {
    id: string;
    amountCents: number;
    history: readonly ExpenseData[];
    rulebook: MerchantRulebook | null | undefined;
    allowHeld: boolean;
  }
) {
  const { userId, dek } = context;
  const { id, amountCents, history, rulebook, allowHeld } = options;
  const type = tapCategory(payload.merchant, {
    rulebook,
    history,
    cat: resolveCategory(payload.cat ?? ''),
  });
  const date = `${payload.at.slice(0, 10)}T00:00:00.000Z`;
  const marker = {
    v: 1 as const,
    at: payload.at,
    sgd: payload.cur === 'SGD',
  };
  const [item, info, amount, capture] = await Promise.all([
    encryptPayload(payload.merchant, dek),
    encryptPayload('', dek),
    encryptPayload(String(amountCents / 100), dek),
    encryptPayload(JSON.stringify(marker), dek),
  ]);
  const outcome = await fileCapture(
    userId,
    inboxId,
    { id, date, type, item, info, amount, capture },
    { allowHeld }
  );
  const saved: ExpenseData = {
    id,
    date,
    type,
    item: payload.merchant,
    info: '',
    amount: amountCents / 100,
    splitType: 'self',
    splits: [],
    capture: { ...marker, card: '' },
  };
  const entry: CaptureFiledEntry = {
    id,
    merchant: payload.merchant,
    amountCents,
    date,
    category: type,
  };
  return { outcome, saved, entry };
}

const derivedId = (dek: Buffer, payload: CapturePayload, amountCents: number) =>
  deriveCaptureId(dek, {
    amountCents,
    merchant: payload.merchant,
    card: '',
    at: payload.at,
  });

/** Files pending taps and returns the ones that wait on the owner. */
export async function runCaptureInbox(): Promise<CaptureInboxResult> {
  const { userId, dek, supabase } = await requireActionContext();
  // Runs even with an empty inbox: a swapped key must be caught before the next tap.
  const keypair = await checkCaptureKeypair(supabase, userId, dek);
  if (keypair.status === 'none') return idle;
  if (keypair.status === 'reset') return { ...idle, reset: true };

  const rows = await readInbox(supabase, userId);
  const held: CaptureHeldEntry[] = [];
  const pending: InboxRow[] = [];
  for (const row of rows) {
    if (row.held_reason) {
      held.push(
        heldEntry(
          row.id,
          row.held_reason,
          readPayload(keypair.privateKey, row.sealed)
        )
      );
    } else pending.push(row);
  }
  if (pending.length === 0) return { ...idle, held };

  await checkVaultDek(supabase, userId, dek);
  const filed: CaptureFiledEntry[] = [];
  let newlyHeld = 0;
  let failed = false;

  const hold = async (
    row: InboxRow,
    reason: CaptureHeldReason,
    payload: CapturePayload | null
  ) => {
    if (!(await holdCapture(userId, row.id, reason))) return;
    newlyHeld += 1;
    held.push(heldEntry(row.id, reason, payload));
  };

  try {
    const [expenses, rulebook] = await Promise.all([
      getExpenses(),
      readRulebook(),
    ]);
    const history = [...expenses];
    for (const row of pending.slice(0, BATCH_SIZE)) {
      const payload = readPayload(keypair.privateKey, row.sealed);
      if (!payload) {
        await hold(row, 'unreadable', null);
        continue;
      }
      if (payload.cur !== 'SGD') {
        await hold(row, 'needs-amount', payload);
        continue;
      }
      const { amountCents, merchant, at } = payload;
      const id = derivedId(dek, payload, amountCents);
      if (isPossibleDuplicate({ id, amountCents, merchant, at }, history)) {
        await hold(row, 'possible-duplicate', payload);
        continue;
      }
      const { outcome, saved, entry } = await fileTap(
        { userId, dek },
        row.id,
        payload,
        { id, amountCents, history, rulebook, allowHeld: false }
      );
      if (outcome === 'filed') {
        filed.push(entry);
        history.push(saved);
      } else if (outcome === 'duplicate') {
        // The RPC already marked the row held.
        newlyHeld += 1;
        held.push(heldEntry(row.id, 'possible-duplicate', payload));
      } else if (outcome === 'gone') {
        // Another run probably filed it, so later near matches must still be held.
        history.push(saved);
      }
    }
  } catch {
    // Reported rather than thrown, so the client still refreshes what was filed.
    logger.error('capture filing stopped early');
    failed = true;
  }

  return {
    reset: false,
    filed,
    newlyHeld,
    held,
    hasMore: pending.length > BATCH_SIZE,
    failed,
  };
}

/** The owner's Add on a held tap. `sgdAmount` is required for a foreign one. */
export async function addCaptureInboxEntry(
  inboxId: string,
  sgdAmount?: string
): Promise<CaptureAddOutcome> {
  const rowId = parseOrThrow(INBOX_ID, inboxId, 'capture.inbox.id');
  const entered = SGD_AMOUNT.safeParse(sgdAmount);
  if (!entered.success) return { status: 'needs-amount' };

  const { userId, dek, supabase } = await requireActionContext();
  await checkVaultDek(supabase, userId, dek);
  const keypair = await checkCaptureKeypair(supabase, userId, dek);
  if (keypair.status === 'reset') return { status: 'reset' };
  if (keypair.status !== 'ok') return { status: 'gone' };

  const [row] = await readInbox(supabase, userId, rowId);
  if (!row) return { status: 'gone' };
  const payload = readPayload(keypair.privateKey, row.sealed);
  if (!payload) return { status: 'unreadable' };
  const foreign = payload.cur !== 'SGD';
  const amountCents = foreign ? entered.data : payload.amountCents;
  if (amountCents === undefined) return { status: 'needs-amount' };

  const [history, rulebook] = await Promise.all([
    getExpenses(),
    readRulebook(),
  ]);
  let id: string;
  if (row.held_reason === 'possible-duplicate') {
    // The owner says it is a second purchase.
    id = randomUUID();
  } else {
    id = derivedId(dek, payload, amountCents);
    const { merchant, at } = payload;
    if (isPossibleDuplicate({ id, amountCents, merchant, at }, history)) {
      const marked = await holdCapture(userId, rowId, 'possible-duplicate');
      return { status: marked ? 'duplicate' : 'gone' };
    }
  }

  const { outcome, entry } = await fileTap({ userId, dek }, rowId, payload, {
    id,
    amountCents,
    history,
    rulebook,
    allowHeld: true,
  });
  if (outcome === 'filed') return { status: outcome, entry };
  // `held` cannot happen with allowHeld set.
  return { status: outcome === 'held' ? 'gone' : outcome };
}

export async function discardCaptureInboxEntry(inboxId: string): Promise<void> {
  const rowId = parseOrThrow(INBOX_ID, inboxId, 'capture.inbox.id');
  const { userId, dek, supabase } = await requireActionContext();
  await checkVaultDek(supabase, userId, dek);
  await discardCapture(userId, rowId);
}

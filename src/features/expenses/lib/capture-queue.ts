import { z } from 'zod';
import {
  CAPTURE_QUEUE_KEY,
  CAPTURE_QUEUE_MAX,
  CAPTURE_QUEUE_MAX_AGE_MS,
  EXPENSE_TYPES,
} from '../constants';
import type { ExpenseType } from '../types';

// Plaintext on the device by owner decision: only the fields parsed from the
// capture link are kept, never the DEK, PIN, category history or the HMAC
// capture id. Entries leave on save, discard or expiry.
export const captureQueueEntrySchema = z.strictObject({
  key: z.string().min(1).max(64),
  merchant: z.string().min(1).max(256),
  amountCents: z.number().int().positive().max(999_999_999_999),
  card: z.string().max(128).default(''),
  type: z.enum(EXPENSE_TYPES as [ExpenseType, ...ExpenseType[]]),
  at: z.iso.datetime({ offset: true }),
  sgd: z.boolean(),
  queuedAt: z.number().int().nonnegative(),
});

export type CaptureQueueEntry = z.infer<typeof captureQueueEntrySchema>;
export type CaptureQueueInput = Omit<CaptureQueueEntry, 'key' | 'queuedAt'>;

function storage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function write(entries: CaptureQueueEntry[]): boolean {
  const store = storage();
  if (!store) return false;
  try {
    if (entries.length === 0) store.removeItem(CAPTURE_QUEUE_KEY);
    else store.setItem(CAPTURE_QUEUE_KEY, JSON.stringify(entries));
    return true;
  } catch {
    return false;
  }
}

function newKey(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
}

/** Drops invalid and expired entries and persists the cleaned list. */
export function readCaptureQueue(
  now: number = Date.now()
): CaptureQueueEntry[] {
  const store = storage();
  if (!store) return [];
  let raw: unknown;
  try {
    const text = store.getItem(CAPTURE_QUEUE_KEY);
    if (text === null) return [];
    raw = JSON.parse(text);
  } catch {
    write([]);
    return [];
  }
  const candidates: unknown[] = Array.isArray(raw) ? raw : [];
  const entries = candidates
    .map((candidate) => captureQueueEntrySchema.safeParse(candidate))
    .flatMap((result) => (result.success ? [result.data] : []))
    .filter((entry) => now - entry.queuedAt <= CAPTURE_QUEUE_MAX_AGE_MS);
  if (entries.length !== candidates.length || !Array.isArray(raw)) {
    write(entries);
  }
  return entries;
}

/** Returns the new entry's key, or null when storage is unavailable. */
export function enqueueCapture(
  input: CaptureQueueInput,
  now: number = Date.now()
): string | null {
  const key = newKey();
  const entry = captureQueueEntrySchema.safeParse({
    ...input,
    key,
    queuedAt: now,
  });
  if (!entry.success) return null;
  const next = [...readCaptureQueue(now), entry.data].slice(-CAPTURE_QUEUE_MAX);
  return write(next) ? key : null;
}

export function removeCaptureQueueEntry(key: string): void {
  write(readCaptureQueue().filter((entry) => entry.key !== key));
}

export function clearCaptureQueue(): void {
  write([]);
}

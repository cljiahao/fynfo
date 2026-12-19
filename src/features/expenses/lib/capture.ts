import { PAGE_ROUTES } from '@/lib/constants/routes';
import { z } from 'zod';
import { EXPENSE_TYPES, EXPENSE_TYPE_LABELS } from '../constants';
import type { ExpenseType } from '../types';

export const expenseCaptureMarkerSchema = z.strictObject({
  v: z.literal(1),
  // Rows captured before the card map was removed carry it; new rows omit it.
  card: z.string().max(200).default(''),
  at: z.iso.datetime({ offset: true }),
  sgd: z.boolean(),
});

export type ExpenseCaptureMarker = z.infer<typeof expenseCaptureMarkerSchema>;
export type ExpenseCaptureMarkerInput = z.input<
  typeof expenseCaptureMarkerSchema
>;

export const CAPTURE_FRAGMENT_MAX_LENGTH = 2048;
const AMOUNT_PATTERN = /^\d{1,12}(\.\d{1,2})?$/;
const MS_PER_DAY = 86_400_000;
const FUTURE_LIMIT_MS = MS_PER_DAY;
const PAST_LIMIT_MS = 400 * MS_PER_DAY;

function withinCaptureWindow(value: string): boolean {
  const delta = Date.parse(value) - Date.now();
  return delta <= FUTURE_LIMIT_MS && delta >= -PAST_LIMIT_MS;
}

/** Older links and form-style encoders turn the `+` of `+08:00` into a space. */
function restoreOffsetPlus(value: string): string {
  return value.trim().replace(/ (\d{2}:\d{2})$/, '+$1');
}

const pad = (value: number) => String(value).padStart(2, '0');

/** Local wall-clock time with its UTC offset, so the date shown is the owner's day. */
export function captureTimestamp(now: Date = new Date()): string {
  const offset = -now.getTimezoneOffset();
  const sign = offset >= 0 ? '+' : '-';
  const abs = Math.abs(offset);
  const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const time = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
  return `${date}T${time}${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

function amountToCents(value: string): number {
  const [whole = '0', fraction = ''] = value.split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}

/** `&`, `/`, `-`, spaces and underscores are one separator; "and" is dropped. */
function categoryKey(value: string): string {
  return value
    .toLowerCase()
    .replace(/&/g, ' and ')
    .split(/[\s/_-]+/)
    .filter((token) => token !== '' && token !== 'and')
    .join('_');
}

const CATEGORY_BY_KEY = new Map<string, ExpenseType>(
  EXPENSE_TYPES.flatMap((type) => [
    [categoryKey(type), type] as const,
    [categoryKey(EXPENSE_TYPE_LABELS[type]), type] as const,
  ])
);

/** Resolves a slug or display label; null when nothing matches. */
export function resolveCaptureCategory(
  value: string | undefined
): ExpenseType | null {
  return CATEGORY_BY_KEY.get(categoryKey(value ?? '')) ?? null;
}

export const captureFragmentSchema = z
  .strictObject({
    amt: z
      .string()
      .regex(AMOUNT_PATTERN)
      .transform(amountToCents)
      .refine((cents) => cents > 0),
    // A missing code means the Shortcut could not read one; treat it as SGD
    // rather than refusing the capture.
    cur: z.preprocess(
      (value) =>
        typeof value === 'string' && value.trim() === '' ? undefined : value,
      z
        .string()
        .transform((value) => value.trim().toUpperCase())
        .pipe(z.string().regex(/^[A-Z]{3}$/))
        .optional()
    ),
    merchant: z.string().trim().min(1).max(256),
    // Still sent by older Shortcuts; kept only as an input to the capture id.
    card: z.string().trim().max(128).default(''),
    cat: z
      .string()
      .optional()
      .transform((value): ExpenseType | null => resolveCaptureCategory(value)),
    at: z.preprocess(
      (value) =>
        typeof value === 'string' && value.trim() === '' ? undefined : value,
      z
        .string()
        .transform(restoreOffsetPlus)
        .pipe(z.iso.datetime({ offset: true }))
        .refine(withinCaptureWindow)
        .optional()
    ),
  })
  .transform(({ amt, cur, at, ...rest }) => ({
    ...rest,
    // Without `at` the capture is stamped once, when the page first parses it.
    at: at ?? captureTimestamp(),
    amountCents: amt,
    sgd: (cur ?? 'SGD') === 'SGD',
  }));

export type CaptureDraft = z.output<typeof captureFragmentSchema>;

const FRAGMENT_KEY_START = /(?:^|&)(amt|cur|merchant|card|cat|at)=/g;
// A leftover `&name=` inside a value is a key this page does not know.
const UNKNOWN_KEY = /&[A-Za-z][A-Za-z0-9_]*=/;

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * Shortcuts can paste merchant and card names without URL Encode, so `&`, `+`,
 * `%` and spaces may appear raw inside a value. A new parameter therefore starts
 * only at `&` followed by a known key and `=`; every value is decoded when it is
 * valid percent-encoding and kept verbatim otherwise. `+` stays a plus.
 */
function splitCaptureFragment(raw: string): Record<string, string> | null {
  const fields: Record<string, string> = {};
  const starts = [...raw.matchAll(FRAGMENT_KEY_START)];
  const first = starts[0];
  if (!first || first.index !== 0) return null;
  for (const [i, match] of starts.entries()) {
    const key = match[1];
    if (key === undefined || key in fields) return null;
    const valueStart = match.index + match[0].length;
    const end = starts[i + 1]?.index ?? raw.length;
    const value = raw.slice(valueStart, end);
    if (UNKNOWN_KEY.test(value)) return null;
    fields[key] = safeDecode(value);
  }
  return fields;
}

/** Returns null for anything that is not a complete, valid capture. */
export function parseCaptureFragment(hash: string): CaptureDraft | null {
  if (hash.length > CAPTURE_FRAGMENT_MAX_LENGTH) return null;
  const fields = splitCaptureFragment(hash.replace(/^#/, ''));
  if (!fields) return null;
  const parsed = captureFragmentSchema.safeParse(fields);
  return parsed.success ? parsed.data : null;
}

export const captureInputSchema = z.strictObject({
  amountCents: z.number().int().positive().max(999_999_999_999),
  merchant: z.string().trim().min(1).max(256),
  card: z.string().trim().max(128).default(''),
  type: z.enum(EXPENSE_TYPES as [ExpenseType, ...ExpenseType[]]),
  at: z.iso.datetime({ offset: true }).refine(withinCaptureWindow),
  sgd: z.boolean(),
  saveAsNew: z.boolean().default(false),
});

export type CaptureInput = z.input<typeof captureInputSchema>;
export type CaptureOutcome =
  | { status: 'saved'; id: string }
  | { status: 'duplicate' }
  | { status: 'invalid' }
  | { status: 'unavailable' };

export const CAPTURE_SHORTCUT_PROMPT = `Pick exactly one category for this card purchase. Reply with the category
word only, in lowercase, no punctuation.
Allowed: ${EXPENSE_TYPES.join(', ')}.
Merchant: {Merchant}`;

export const CAPTURE_SHORTCUT_URL_TEMPLATE = `${PAGE_ROUTES.EXPENSE_CAPTURE}#amt=<Amount>&cur=<Currency>&merchant=<Merchant>&card=<Card or Pass>`;

/** The pasted link carries bracketed names the owner swaps for Shortcut variables. */
export function buildCaptureLinkTemplate(origin: string): string {
  return `${origin}${CAPTURE_SHORTCUT_URL_TEMPLATE}`;
}

const CAPTURE_INSTALL_URL_PREFIX = 'https://www.icloud.com/shortcuts/';

export function isCaptureInstallUrl(url: string): boolean {
  return (
    url.startsWith(CAPTURE_INSTALL_URL_PREFIX) &&
    url.length > CAPTURE_INSTALL_URL_PREFIX.length &&
    !/\s/.test(url)
  );
}

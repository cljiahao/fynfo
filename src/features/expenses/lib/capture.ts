import { PAGE_ROUTES } from '@/lib/constants/routes';
import { z } from 'zod';
import { EXPENSE_TYPES, EXPENSE_TYPE_LABELS } from '../constants';
import type { ExpenseType } from '../types';

export const expenseCaptureMarkerSchema = z.strictObject({
  v: z.literal(1),
  card: z.string().min(1).max(200),
  at: z.iso.datetime({ offset: true }),
  sgd: z.boolean(),
});

export type ExpenseCaptureMarker = z.infer<typeof expenseCaptureMarkerSchema>;

export const CAPTURE_FRAGMENT_MAX_LENGTH = 2048;
const AMOUNT_PATTERN = /^\d{1,12}(\.\d{1,2})?$/;
const MS_PER_DAY = 86_400_000;
const FUTURE_LIMIT_MS = MS_PER_DAY;
const PAST_LIMIT_MS = 400 * MS_PER_DAY;

function withinCaptureWindow(value: string): boolean {
  const delta = Date.parse(value) - Date.now();
  return delta <= FUTURE_LIMIT_MS && delta >= -PAST_LIMIT_MS;
}

/** URLSearchParams turns an unencoded `+08:00` offset into ` 08:00`. */
function restoreOffsetPlus(value: string): string {
  return value.trim().replace(/ (\d{2}:\d{2})$/, '+$1');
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
    card: z.string().trim().min(1).max(128),
    cat: z
      .string()
      .optional()
      .transform((value): ExpenseType | null => resolveCaptureCategory(value)),
    at: z
      .string()
      .transform(restoreOffsetPlus)
      .pipe(z.iso.datetime({ offset: true }))
      .refine(withinCaptureWindow),
  })
  .transform(({ amt, cur, ...rest }) => ({
    ...rest,
    amountCents: amt,
    sgd: (cur ?? 'SGD') === 'SGD',
  }));

export type CaptureDraft = z.output<typeof captureFragmentSchema>;

/** Returns null for anything that is not a complete, valid capture. */
export function parseCaptureFragment(hash: string): CaptureDraft | null {
  if (hash.length > CAPTURE_FRAGMENT_MAX_LENGTH) return null;
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const parsed = captureFragmentSchema.safeParse(Object.fromEntries(params));
  return parsed.success ? parsed.data : null;
}

export const captureInputSchema = z.strictObject({
  amountCents: z.number().int().positive().max(999_999_999_999),
  merchant: z.string().trim().min(1).max(256),
  card: z.string().trim().min(1).max(128),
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

export const CAPTURE_SHORTCUT_URL_TEMPLATE = `${PAGE_ROUTES.EXPENSE_CAPTURE}#amt=<Amount>&cur=<Currency>&merchant=<Merchant>&card=<Card or Pass>&at=<Current Date, ISO 8601>`;

const CAPTURE_INSTALL_URL_PREFIX = 'https://www.icloud.com/shortcuts/';

export function isCaptureInstallUrl(url: string): boolean {
  return (
    url.startsWith(CAPTURE_INSTALL_URL_PREFIX) &&
    url.length > CAPTURE_INSTALL_URL_PREFIX.length &&
    !/\s/.test(url)
  );
}

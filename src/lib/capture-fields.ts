import { z } from 'zod';

// Field rules for an Apple Pay capture; they must accept exactly what the capture page accepts.

const AMOUNT_PATTERN = /^\d{1,12}(\.\d{1,2})?$/;
/** Bounds the outside text before any pattern runs over it. */
const MONEY_TEXT_MAX = 64;
const SPLIT_PATTERN = /^(\D*)(\d(?:[\d.,]*\d)?)(\D*)$/;
const NUMBER_PATTERN = /^(?:[1-9]\d{0,2}(?:,\d{3})+|\d+)(?:\.\d{1,2})?$/;
const TOKEN_PATTERN = /^[\p{L}\p{Sc}]{1,4}\.?$/u;
/** `$.50` or `SGD.50` is likely half a dollar, whereas the dot in `Rs.50` abbreviates. */
const LEADING_DECIMAL_PATTERN = /(?:[^\p{L}]|sgd)\.$/iu;
const MAX_WHOLE_DIGITS = 12;
const UNKNOWN_CURRENCY = 'XXX';
const TOKEN_CURRENCIES = new Map<string, string | undefined>([
  ['$', undefined],
  ['S$', 'SGD'],
  ['US$', 'USD'],
  ['A$', 'AUD'],
  ['HK$', 'HKD'],
  ['NZ$', 'NZD'],
  ['NT$', 'TWD'],
  ['CA$', 'CAD'],
  ['\u20ac', 'EUR'],
  ['\u00a3', 'GBP'],
  ['RM', 'MYR'],
  ['JP\u00a5', 'JPY'],
  ['CN\u00a5', 'CNY'],
  ['\u20a9', 'KRW'],
  ['\u20b9', 'INR'],
  ['\u20b1', 'PHP'],
  ['\u20ab', 'VND'],
]);
const MS_PER_DAY = 86_400_000;
const FUTURE_LIMIT_MS = MS_PER_DAY;
const PAST_LIMIT_MS = 400 * MS_PER_DAY;

export function withinCaptureWindow(value: string): boolean {
  const delta = Date.parse(value) - Date.now();
  return delta <= FUTURE_LIMIT_MS && delta >= -PAST_LIMIT_MS;
}

/** Older links and form-style encoders turn the `+` of `+08:00` into a space. */
function restoreOffsetPlus(value: string): string {
  return value.trim().replace(/ (\d{2}:\d{2})$/, '+$1');
}

function amountToCents(value: string): number {
  const [whole = '0', fraction = ''] = value.split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}

/** Undefined when the token names no currency. */
function currencyFromToken(token: string): string | undefined {
  // Only ASCII is upper-cased: some other letters upper-case into `S` or `I`.
  const key = token
    .replace(/\.$/, '')
    .replace(/[a-z]+/g, (letters) => letters.toUpperCase());
  if (TOKEN_CURRENCIES.has(key)) return TOKEN_CURRENCIES.get(key);
  return /^[A-Z]{3}$/.test(key) ? key : UNKNOWN_CURRENCY;
}

export interface CaptureAmount {
  cents: number;
  /** Undefined when the text names no currency. */
  currency: string | undefined;
}

/**
 * Reads one positive amount with at most one currency token before or after it,
 * such as `US$1,234.50`. Null for anything else.
 */
export function parseCaptureAmountText(raw: string): CaptureAmount | null {
  if (raw.length > MONEY_TEXT_MAX) return null;
  const parts = SPLIT_PATTERN.exec(raw.trim());
  if (!parts) return null;
  const [, before = '', number = '', after = ''] = parts;
  if (LEADING_DECIMAL_PATTERN.test(before)) return null;
  const tokens = [before.trim(), after.trim()].filter((token) => token !== '');
  if (tokens.length > 1) return null;
  const [token] = tokens;
  if (token !== undefined && !TOKEN_PATTERN.test(token)) return null;
  if (!NUMBER_PATTERN.test(number)) return null;
  const digits = number.replaceAll(',', '');
  if ((digits.split('.')[0] ?? '').length > MAX_WHOLE_DIGITS) return null;
  const cents = amountToCents(digits);
  if (cents <= 0) return null;
  return {
    cents,
    currency: token === undefined ? undefined : currencyFromToken(token),
  };
}

/**
 * The currency a tap is filed under. A foreign name in either place wins, so a
 * foreign tap is never filed as SGD.
 */
export function captureCurrencyOf(
  fromAmount: string | undefined,
  fromCur: string | undefined
): string {
  const [first, second = first] = [fromAmount, fromCur].filter(
    (code) => code !== undefined && code !== 'SGD'
  );
  if (first === undefined) return 'SGD';
  return first === second ? first : UNKNOWN_CURRENCY;
}

const blankAsMissing = (value: unknown) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

/** Decimal string in, positive cents out. For the amount the owner types. */
export const captureAmountSchema = z
  .string()
  .regex(AMOUNT_PATTERN)
  .transform(amountToCents)
  .refine((cents) => cents > 0);

/** The amount as Wallet formats it, currency text included. */
export const captureAmountTextSchema = z.string().transform((value, ctx) => {
  const amount = parseCaptureAmountText(value);
  if (amount) return amount;
  // The issue carries no input, so raw amount text cannot reach a log.
  ctx.addIssue({ code: 'custom', message: 'Unreadable amount' });
  return z.NEVER;
});

/** Undefined when no currency is named; an unrecognised name is `XXX`. */
export const captureCurrencySchema = z
  .string()
  .max(MONEY_TEXT_MAX)
  .transform((value) => {
    const token = value.trim();
    if (token === '') return undefined;
    return TOKEN_PATTERN.test(token)
      ? currencyFromToken(token)
      : UNKNOWN_CURRENCY;
  })
  .optional();

export const captureMerchantSchema = z.string().trim().min(1).max(256);

/** ISO time with an offset; the caller decides what a missing value means. */
export const captureAtSchema = z.preprocess(
  blankAsMissing,
  z
    .string()
    .transform(restoreOffsetPlus)
    .pipe(z.iso.datetime({ offset: true }))
    .refine(withinCaptureWindow)
    .optional()
);

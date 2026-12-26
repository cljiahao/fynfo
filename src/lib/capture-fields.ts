import {
  amountToCents,
  currencyFromToken,
  MONEY_TEXT_MAX,
  parseCaptureAmountText,
  TOKEN_PATTERN,
  UNKNOWN_CURRENCY,
} from '@/lib/amount-text';
import { z } from 'zod';

// Field rules for an Apple Pay capture; they must accept exactly what the capture page accepts.

const AMOUNT_PATTERN = /^\d{1,12}(\.\d{1,2})?$/;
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

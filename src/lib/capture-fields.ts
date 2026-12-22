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

function amountToCents(value: string): number {
  const [whole = '0', fraction = ''] = value.split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}

const blankAsMissing = (value: unknown) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

/** Decimal string in, positive cents out. */
export const captureAmountSchema = z
  .string()
  .regex(AMOUNT_PATTERN)
  .transform(amountToCents)
  .refine((cents) => cents > 0);

/** Undefined when the Shortcut could not read a code; callers treat that as SGD. */
export const captureCurrencySchema = z.preprocess(
  blankAsMissing,
  z
    .string()
    .transform((value) => value.trim().toUpperCase())
    .pipe(z.string().regex(/^[A-Z]{3}$/))
    .optional()
);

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

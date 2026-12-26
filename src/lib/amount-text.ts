export type TypedCurrency = 'SGD' | 'USD';

/** Empty text gives 0 and junk gives NaN, so callers keep their own guards. */
export function amountFromText(text: string): number {
  return Number(text.replaceAll(',', ''));
}

// Commas count only as thousands separators: `1,20` or `0,500` may be a decimal
// comma, and reading either as a whole number would inflate the figure.
const TYPED_AMOUNT =
  /^(?:(\$|S\$|SGD|US\$|USD)\s*)?((?:(?:[1-9]\d{0,2}(?:,\d{3})+|\d+)(?:\.\d*)?|\.\d+))$/i;

const NAMED_CURRENCIES: Record<string, TypedCurrency> = {
  S$: 'SGD',
  SGD: 'SGD',
  US$: 'USD',
  USD: 'USD',
};

/**
 * A non-negative figure typed into a field held in `currency`; null when empty
 * or unreadable. A bare `$` means the field's own currency. A named currency
 * must match it, so a foreign figure is never read as SGD or the reverse.
 */
export function parseTypedNumber(
  text: string,
  currency?: TypedCurrency
): number | null {
  const match = TYPED_AMOUNT.exec(text.trim());
  if (!match) return null;
  const [, token, digits] = match;
  if (token && token !== '$') {
    if (NAMED_CURRENCIES[token.toUpperCase()] !== currency) return null;
  }
  const value = amountFromText(digits);
  return Number.isFinite(value) ? value : null;
}

// Captured amount text: what Wallet or a bank prints, currency name included.

/** Bounds the outside text before any pattern runs over it. */
export const MONEY_TEXT_MAX = 64;
const SPLIT_PATTERN = /^(\D*)(\d(?:[\d.,]*\d)?)(\D*)$/;
const NUMBER_PATTERN = /^(?:[1-9]\d{0,2}(?:,\d{3})+|\d+)(?:\.\d{1,2})?$/;
export const TOKEN_PATTERN = /^[\p{L}\p{Sc}]{1,4}\.?$/u;
/** `$.50` or `SGD.50` is likely half a dollar, whereas the dot in `Rs.50` abbreviates. */
const LEADING_DECIMAL_PATTERN = /(?:[^\p{L}]|sgd)\.$/iu;
const MAX_WHOLE_DIGITS = 12;
export const UNKNOWN_CURRENCY = 'XXX';
export const TOKEN_CURRENCIES = new Map<string, string | undefined>([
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
export function amountToCents(value: string): number {
  const [whole = '0', fraction = ''] = value.split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}

/** Undefined when the token names no currency. */
export function currencyFromToken(token: string): string | undefined {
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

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

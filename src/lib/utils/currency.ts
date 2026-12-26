const SGD_FORMATTER = new Intl.NumberFormat('en-SG', {
  style: 'currency',
  currency: 'SGD',
  minimumFractionDigits: 2,
});

const SGD_WHOLE_FORMATTER = new Intl.NumberFormat('en-SG', {
  style: 'currency',
  currency: 'SGD',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

const USD_FORMATTER = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
});

const CURRENCY_FORMATTERS = {
  SGD: SGD_FORMATTER,
  USD: new Intl.NumberFormat('en-SG', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
  }),
};

export function formatSGD(value: number): string {
  return SGD_FORMATTER.format(value);
}

export function formatSGDWhole(value: number): string {
  return SGD_WHOLE_FORMATTER.format(value);
}

export function formatUSD(value: number): string {
  return USD_FORMATTER.format(value);
}

export function formatCurrency(
  value: number,
  currency: 'SGD' | 'USD' = 'SGD'
): string {
  return CURRENCY_FORMATTERS[currency].format(value);
}

const COUNT_FORMATTER = new Intl.NumberFormat('en-SG', {
  maximumFractionDigits: 3,
});

export function formatCount(n: number): string {
  return COUNT_FORMATTER.format(n);
}

const AMOUNT_FORMATTER = new Intl.NumberFormat('en-SG', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** `1,200.00`: two decimals, grouped, no symbol. */
export function formatAmount(n: number): string {
  // `+ 0` so a negative zero never shows as `-0.00`.
  return AMOUNT_FORMATTER.format(n + 0);
}

export function formatSGDCode(n: number): string {
  return `SGD ${formatAmount(n)}`;
}

/** Integer arithmetic, so large totals keep every cent. Not for negatives. */
export function formatSGDCents(cents: number): string {
  const value = BigInt(cents);
  const whole = formatCount(Number(value / BigInt(100)));
  return `SGD ${whole}.${String(value % BigInt(100)).padStart(2, '0')}`;
}

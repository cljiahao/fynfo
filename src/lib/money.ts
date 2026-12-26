export function toCents(amount: number): number {
  return Math.round(amount * 100);
}

export function fromCents(cents: number): number {
  return cents / 100;
}

/** Two decimals. `-0` and `NaN` pass through; JSON views turn them into 0. */
export function round2(value: number): number {
  return fromCents(toCents(value));
}

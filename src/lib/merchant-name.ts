/**
 * Comparison form of a merchant name; never store or show the result. NFC runs
 * again because lower-casing can leave a string decomposed.
 */
export function normalizeMerchant(value: string): string {
  return value
    .normalize('NFC')
    .trim()
    .replace(/\s+/gu, ' ')
    .toLowerCase()
    .normalize('NFC');
}

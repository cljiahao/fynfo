import { normalizeMerchant } from './matching';

// Card-network and payment-rail prefixes that banks and Wallet add in front of
// the merchant name but a person never types.
export const NOISE_TOKENS: ReadonlySet<string> = new Set([
  'visa',
  'mastercard',
  'master',
  'nets',
  'paywave',
  'paypass',
  'apple',
  'pay',
  'qr',
  'pos',
  'purchase',
  'singapore',
  'sg',
  'sgp',
]);

/** Words that identify a merchant, ignoring digits, store numbers and bank noise. */
export function merchantTokens(value: string): string[] {
  const words = normalizeMerchant(value)
    .replace(/['’‘ʼ]/gu, '')
    .replace(/\p{N}+/gu, ' ')
    .replace(/[^\p{L}\p{M}]+/gu, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
  const tokens = words.filter((word) => !NOISE_TOKENS.has(word));
  // A name made only of noise words (for example "Apple Pay") still compares.
  return [...new Set(tokens.length ? tokens : words)];
}

/** Shared tokens divided by the smaller token count; 0 when either side is empty. */
export function merchantOverlap(a: string, b: string): number {
  const left = merchantTokens(a);
  const right = new Set(merchantTokens(b));
  const smaller = Math.min(left.length, right.size);
  if (smaller === 0) return 0;
  return left.filter((token) => right.has(token)).length / smaller;
}

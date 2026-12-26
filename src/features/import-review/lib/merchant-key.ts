import { normalizeMerchant } from '@/lib/merchant-name';

const COUNTRY_TOKENS = new Set(['singapore', 'sg', 'sgp']);
const MIN_LETTERS = 3;

function isTrailingNoise(token: string): boolean {
  return COUNTRY_TOKENS.has(token) || (token.length >= 4 && /\d/.test(token));
}

/** What two lines of the same shop share once the bank's per-transaction
 * reference and country suffix are gone. */
export function merchantKey(text: string): string {
  const full = normalizeMerchant(text);
  const tokens = full.split(' ');
  // The first word is the merchant's name even when it has digits (7-eleven).
  while (tokens.length > 1 && isTrailingNoise(tokens[tokens.length - 1]))
    tokens.pop();
  const key = tokens.join(' ');
  return (key.match(/\p{L}/gu)?.length ?? 0) < MIN_LETTERS ? full : key;
}

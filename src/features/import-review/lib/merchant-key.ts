const COUNTRY_TOKENS = new Set(['singapore', 'sg', 'sgp']);
const MIN_LETTERS = 3;

// Same rule as the expenses feature's merchant normaliser, which its barrel
// does not export.
function normalize(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

function isTrailingNoise(token: string): boolean {
  return COUNTRY_TOKENS.has(token) || (token.length >= 4 && /\d/.test(token));
}

/** What two lines of the same shop share once the bank's per-transaction
 * reference and country suffix are gone. */
export function merchantKey(text: string): string {
  const full = normalize(text);
  const tokens = full.split(' ');
  // The first word is the merchant's name even when it has digits (7-eleven).
  while (tokens.length > 1 && isTrailingNoise(tokens[tokens.length - 1]))
    tokens.pop();
  const key = tokens.join(' ');
  return (key.match(/\p{L}/gu)?.length ?? 0) < MIN_LETTERS ? full : key;
}

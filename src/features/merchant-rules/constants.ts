// What a save may write. It stays below the read limits so a build that only
// knows version 1 can always read what this one saved.
export const MERCHANT_RULE_LIMITS = {
  rules: 100,
  text: 256,
  payloadBytes: 131_072,
  ciphertextBytes: 262_144,
} as const;

// What a stored or restored rulebook may hold. 147,000 bytes is the most that
// still encrypts to under `ciphertextBytes`.
export const MERCHANT_RULE_READ_LIMITS = {
  rules: 500,
  names: 20,
  dismissed: 300,
  payloadBytes: 147_000,
} as const;

// Server actions run one at a time, so a read that hangs would hold up the save queued behind it.
export const MERCHANT_RULEBOOK_READ_TIMEOUT_MS = 5_000;

export const MERCHANT_BANKS = [
  'uob',
  'dbs',
  'hsbc',
  'citibank',
  'paylah',
  'dbs-app',
] as const;
// Listed in the order they are applied.
export const MERCHANT_MATCH_MODES = [
  'exact',
  'name_start',
  'phrase',
  'contains',
] as const;
// The types version 1 can store, which are the ones the rule form offers.
export const MERCHANT_V1_MATCH_MODES = ['exact', 'phrase', 'starts'] as const;
export const MERCHANT_EDITABLE_MATCH_MODES = [
  'exact',
  'phrase',
  'contains',
] as const;

export const MERCHANT_MATCH_MODE_LABELS = {
  exact: 'Exact text',
  name_start: 'Name starts with',
  phrase: 'Contains these words',
  contains: 'Starts with word',
} as const satisfies Record<(typeof MERCHANT_MATCH_MODES)[number], string>;

export const MERCHANT_MATCH_MODE_SHORT_LABELS = {
  exact: 'Exact',
  name_start: 'Name starts with',
  phrase: 'Phrase',
  contains: 'Starts with',
} as const satisfies Record<(typeof MERCHANT_MATCH_MODES)[number], string>;

export const MERCHANT_RULES_PER_PAGE = 10;

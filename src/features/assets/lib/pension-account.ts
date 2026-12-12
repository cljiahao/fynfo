/** CPF accounts plus SRS, the only account names a `pension` snapshot entry may use. RA replaces SA from 55. */
export const PENSION_ACCOUNTS = ['OA', 'SA', 'MA', 'RA', 'SRS'] as const;

export type PensionAccount = (typeof PENSION_ACCOUNTS)[number];

const LONG_NAMES: Record<string, PensionAccount> = {
  ORDINARY: 'OA',
  'ORDINARY ACCOUNT': 'OA',
  SPECIAL: 'SA',
  'SPECIAL ACCOUNT': 'SA',
  MEDISAVE: 'MA',
  'MEDISAVE ACCOUNT': 'MA',
  RETIREMENT: 'RA',
  'RETIREMENT ACCOUNT': 'RA',
  'SUPPLEMENTARY RETIREMENT': 'SRS',
  'SUPPLEMENTARY RETIREMENT SCHEME': 'SRS',
};

function isPensionAccount(value: string): value is PensionAccount {
  return (PENSION_ACCOUNTS as readonly string[]).includes(value);
}

/**
 * Maps a stored pension account name ("OA", "cpf oa", "Ordinary Account") to one of
 * PENSION_ACCOUNTS, or null when it cannot be told apart, so a caller never guesses.
 */
export function normalizePensionAccount(
  raw: string | null | undefined
): PensionAccount | null {
  if (!raw) return null;
  const cleaned = raw
    .trim()
    .toUpperCase()
    .replace(/[\s_-]+/g, ' ')
    .replace(/^CPF\s*/, '')
    .replace(/\s*\(.*\)$/, '')
    .trim();
  if (isPensionAccount(cleaned)) return cleaned;
  return LONG_NAMES[cleaned] ?? null;
}

export interface PensionBalances {
  balances: Record<PensionAccount, number>;
  /** Count of pension entries whose account name did not map. */
  unmapped: number;
}

/** Sums `pension` entries per account; entries in other categories are ignored. */
export function pensionBalances(
  entries: readonly { category: string; account: string; amount: number }[]
): PensionBalances {
  const balances: Record<PensionAccount, number> = {
    OA: 0,
    SA: 0,
    MA: 0,
    RA: 0,
    SRS: 0,
  };
  let unmapped = 0;
  for (const entry of entries) {
    if (entry.category !== 'pension') continue;
    const account = normalizePensionAccount(entry.account);
    if (account === null) unmapped += 1;
    else balances[account] += entry.amount;
  }
  return { balances, unmapped };
}

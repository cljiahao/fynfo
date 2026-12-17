import type { ExpenseData, ExpenseType } from '../types';

/** Matches how the capture id normalises merchant text. */
export function normalizeMerchant(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Most frequent category among past expenses at the same merchant (exact match
 * after normalisation). Ties go to the most recent; `other` only counts when
 * nothing else was used. Runs on decrypted data in the browser only.
 */
export function suggestCategoryForMerchant(
  merchant: string,
  expenses: readonly ExpenseData[]
): ExpenseType | null {
  const target = normalizeMerchant(merchant);
  if (!target) return null;
  const stats = new Map<ExpenseType, { count: number; latest: number }>();
  for (const expense of expenses) {
    if (normalizeMerchant(expense.item) !== target) continue;
    const time = Date.parse(expense.date);
    const entry = stats.get(expense.type) ?? { count: 0, latest: -Infinity };
    entry.count += 1;
    if (time > entry.latest) entry.latest = time;
    stats.set(expense.type, entry);
  }
  const rank = (skipOther: boolean): ExpenseType | null => {
    let best: ExpenseType | null = null;
    let bestStat = { count: 0, latest: -Infinity };
    for (const [type, stat] of stats) {
      if (skipOther && type === 'other') continue;
      if (
        stat.count > bestStat.count ||
        (stat.count === bestStat.count && stat.latest > bestStat.latest)
      ) {
        best = type;
        bestStat = stat;
      }
    }
    return best;
  };
  return rank(true) ?? rank(false);
}

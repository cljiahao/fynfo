import type { ExpenseData, ExpenseType } from '@/features/expenses';
import type { CategoryHistoryResult, StatementCandidate } from '../types';
import { merchantKey } from './merchant-key';

interface Usage {
  count: number;
  latest: string;
}

export type CategoryHistoryLookup = (
  row: Pick<StatementCandidate, 'description' | 'originalDescription'>
) => CategoryHistoryResult;

function yearBefore(date: string): string {
  return `${Number(date.slice(0, 4)) - 1}${date.slice(4)}`;
}

/** Indexes the saved purchases once, so a long statement does not rescan
 * thousands of expenses per line. Runs on decrypted data in the browser only. */
export function createCategoryHistory(
  expenses: readonly ExpenseData[],
  statementEnd: string
): CategoryHistoryLookup {
  const from = yearBefore(statementEnd);
  const index = new Map<string, Map<ExpenseType, Usage>>();
  for (const expense of expenses) {
    const date = expense.date.slice(0, 10);
    // "other" is the import's own default, so it is no evidence of a choice.
    if (
      (expense.kind ?? 'expense') !== 'expense' ||
      expense.type === 'other' ||
      date < from ||
      date > statementEnd
    )
      continue;
    const key = merchantKey(expense.item);
    if (!key) continue;
    const categories = index.get(key) ?? new Map<ExpenseType, Usage>();
    index.set(key, categories);
    const usage = categories.get(expense.type) ?? { count: 0, latest: '' };
    usage.count += 1;
    if (date > usage.latest) usage.latest = date;
    categories.set(expense.type, usage);
  }

  return (row) => {
    const categories =
      index.get(merchantKey(row.description)) ??
      index.get(merchantKey(row.originalDescription));
    if (!categories) return { status: 'none' };
    const [[category]] = [...categories].sort(
      ([, a], [, b]) => b.count - a.count || b.latest.localeCompare(a.latest)
    );
    return { status: categories.size === 1 ? 'known' : 'mixed', category };
  };
}

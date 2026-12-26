import { amountFromText } from '@/lib/amount-text';
import { toCents } from '@/lib/money';
import type { MerchantGroup, RowReadiness, StatementCandidate } from '../types';
import { merchantKey } from './merchant-key';

/** One decision per merchant: collects the lines whose only open question is
 * the category, in statement order. */
export function groupByMerchant(
  entries: readonly { row: StatementCandidate; readiness: RowReadiness }[],
  keyOf: (row: StatementCandidate) => string = (row) =>
    merchantKey(row.description)
): MerchantGroup[] {
  const groups = new Map<string, MerchantGroup>();
  for (const { row, readiness } of entries) {
    if (readiness.status !== 'needs-you' || !readiness.categoryOnly) continue;
    const key = keyOf(row);
    const group = groups.get(key) ?? {
      key,
      merchant: row.description,
      rowIds: [],
      count: 0,
      totalCents: 0,
      suggestedCategory: null,
    };
    groups.set(key, group);
    group.rowIds.push(row.id);
    group.count += 1;
    // A line can be half typed while its card is held in place.
    group.totalCents += toCents(amountFromText(row.amount)) || 0;
    group.suggestedCategory ??= readiness.suggestedCategory;
  }
  return [...groups.values()];
}

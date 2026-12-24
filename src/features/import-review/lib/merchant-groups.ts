import type { MerchantGroup, RowReadiness, StatementCandidate } from '../types';
import { merchantKey } from './merchant-key';

/** One decision per merchant: collects the lines whose only open question is
 * the category, in statement order. */
export function groupByMerchant(
  entries: readonly { row: StatementCandidate; readiness: RowReadiness }[]
): MerchantGroup[] {
  const groups = new Map<string, MerchantGroup>();
  for (const { row, readiness } of entries) {
    if (readiness.status !== 'needs-you' || !readiness.categoryOnly) continue;
    const key = merchantKey(row.description);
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
    group.totalCents += Math.round(
      Number(row.amount.replaceAll(',', '')) * 100
    );
    group.suggestedCategory ??= readiness.suggestedCategory;
  }
  return [...groups.values()];
}

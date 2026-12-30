import type { MerchantRule } from '@/features/merchant-rules';
// Deep import: the barrel also exports client components, which must stay out
// of the server action that files taps.
import { matchMerchantRules } from '../../merchant-rules/lib/matching';
import type { ExpenseData, ExpenseType } from '../types';
import { suggestCategoryForMerchant } from './merchant-category';

/**
 * Category of an Apple Pay tap: saved rules, then past expenses, then the
 * category the Shortcut sent, then `other`.
 */
export function tapCategory(
  merchant: string,
  sources: {
    rules: readonly MerchantRule[];
    history: readonly ExpenseData[];
    cat: ExpenseType | null;
  }
): ExpenseType {
  // A tap names no bank, so only rules for any bank can apply.
  const match = matchMerchantRules(merchant, null, sources.rules);
  const ruled =
    match.status === 'suggestion' ? match.suggestion.category : null;
  const past = suggestCategoryForMerchant(merchant, sources.history);
  // `other` is the default rather than a choice, so it never outranks `cat`.
  return ruled ?? (past === 'other' ? null : past) ?? sources.cat ?? 'other';
}

import type { MerchantRulebook } from '@/features/merchant-rules';
// Deep imports: the barrel also exports client components, which must stay out
// of the server action that files taps.
import { builtInCategory } from '../../merchant-rules/lib/built-in-category';
import { matchMerchantRules } from '../../merchant-rules/lib/matching';
import type { ExpenseData, ExpenseType } from '../types';
import { suggestCategoryForMerchant } from './merchant-category';

/**
 * Category of an Apple Pay tap: saved rules, then past expenses, then the
 * built-in list, then the category the Shortcut sent, then `other`.
 */
export function tapCategory(
  merchant: string,
  sources: {
    /** `null` when none is saved; `undefined` when it has not been read. */
    rulebook: Pick<MerchantRulebook, 'payload'> | null | undefined;
    /** `undefined` when it has not been read. */
    history: readonly ExpenseData[] | undefined;
    cat: ExpenseType | null;
  }
): ExpenseType {
  const { rulebook, history, cat } = sources;
  // A tap names no bank, so only rules for any bank can apply.
  const match = matchMerchantRules(
    merchant,
    null,
    rulebook?.payload.rules ?? []
  );
  const ruled =
    match.status === 'suggestion' ? match.suggestion.category : null;
  const past = suggestCategoryForMerchant(merchant, history ?? []);
  // With either source unread the list could contradict the owner, whether by
  // a rule, a past expense or having switched it off.
  const listed =
    rulebook !== undefined &&
    rulebook?.payload.builtInMerchants !== false &&
    history !== undefined
      ? builtInCategory(merchant)
      : undefined;
  // `other` is the default rather than a choice, so it never outranks a guess.
  return ruled ?? (past === 'other' ? null : past) ?? listed ?? cat ?? 'other';
}

'use client';

import { EXPENSE_TYPE_LABELS, type ExpenseType } from '@/lib/expense-types';
import { useMemo } from 'react';
import { previewMatches } from '../lib/addable-rules';
import type { SuggestionExpense } from '../lib/suggest-rules';
import type { MerchantBank, MerchantRule } from '../types';

type Props = {
  expenses: readonly SuggestionExpense[];
  names: string[];
  matchMode: MerchantRule['matchMode'];
  category: ExpenseType | null;
  bank: MerchantBank | null;
};

/** The saved expenses the open draft would catch on its own. */
export function MatchPreview({
  expenses,
  names,
  matchMode,
  category,
  bank,
}: Props) {
  const result = useMemo(
    () => previewMatches(names, matchMode, category, expenses),
    [names, matchMode, category, expenses]
  );
  const { matches, examples, elsewhere } = result;
  return (
    // Mounted while empty, so the first count is announced too.
    <div role="status" className="text-sm wrap-anywhere">
      {names.length > 0 && (
        <>
          <p>
            {matches === 0
              ? 'No saved expenses match.'
              : `${matches} saved ${matches === 1 ? 'expense matches' : 'expenses match'}, such as ${examples.join(', ')}.`}
            {bank && ' Bank is not checked.'}
          </p>
          {elsewhere.matches > 0 && (
            <p>
              {elsewhere.matches} of them{' '}
              {elsewhere.matches === 1 ? 'is' : 'are'} in another category (
              {elsewhere.categories
                .map((key) => EXPENSE_TYPE_LABELS[key])
                .join(', ')}
              ).
            </p>
          )}
        </>
      )}
    </div>
  );
}

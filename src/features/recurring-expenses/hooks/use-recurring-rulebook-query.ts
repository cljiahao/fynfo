'use client';

import { useQuery } from '@tanstack/react-query';
import { getRecurringRulebook } from '../actions/recurring-actions';
import { RECURRING_RULEBOOK_KEY } from '../constants';

/** Read-only rulebook for consumers that only display it; edits go through useRecurringRulebook. */
export function useRecurringRulebookQuery() {
  return useQuery({
    queryKey: RECURRING_RULEBOOK_KEY,
    queryFn: () => getRecurringRulebook(),
    retry: false,
  });
}

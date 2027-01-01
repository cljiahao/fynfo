'use client';

import { refreshQueriesAfterMutation } from '@/lib/query-refresh';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { saveDividendAllowance } from '../actions/planner-actions';
import { PLANNER_KEY } from '../constants';
import type { DividendAllowanceInput } from '../schemas';

export function useSaveDividendAllowance() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: DividendAllowanceInput) => {
      // Nothing was stored, so the editor has to report a failed save.
      if (!(await saveDividendAllowance(input))) {
        throw new Error('Dividend allowance was not stored');
      }
    },
    onSuccess: () => {
      void refreshQueriesAfterMutation(queryClient, PLANNER_KEY);
    },
  });
}

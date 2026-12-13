'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getCardMap, saveCardMap } from '../actions/card-map-actions';
import type { CardMapEntry } from '../lib/card-map';

export const CARD_MAP_KEY = ['expense-card-map'] as const;

export function useCardMap() {
  return useQuery({
    queryKey: CARD_MAP_KEY,
    queryFn: () => getCardMap(),
    staleTime: Infinity,
  });
}

export function useSaveCardMap() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (entries: CardMapEntry[]) => saveCardMap(entries),
    onSuccess: (_result, entries) => {
      queryClient.setQueryData(CARD_MAP_KEY, entries);
    },
  });
}

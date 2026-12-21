'use client';

import { useQuery } from '@tanstack/react-query';
import { getJournalTimeline } from '../actions/journal-read';

const JOURNAL_KEY = ['invest-api-journal'] as const;

export function useJournalTimeline() {
  return useQuery({
    queryKey: JOURNAL_KEY,
    queryFn: () => getJournalTimeline(),
    retry: false,
  });
}

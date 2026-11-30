'use client';

import { useMutation } from '@tanstack/react-query';
import { publishInvestmentSummary } from '../actions/publish-summary';
import type { Investable } from '../lib/investable';

export type SummaryHolding = {
  ticker: string;
  market: 'SG' | 'US';
  shares: number;
};

export type PublishSummaryInput = {
  surplus: number;
  investable?: Investable;
  holdings?: SummaryHolding[];
};

export function usePublishSummary() {
  return useMutation({
    mutationFn: (input: PublishSummaryInput) => publishInvestmentSummary(input),
  });
}

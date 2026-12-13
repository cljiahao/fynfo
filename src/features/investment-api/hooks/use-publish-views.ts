'use client';

import type {
  CashflowView,
  PlanningView,
  PortfolioView,
} from '@/lib/api-v1/view-schemas';
import { useMutation } from '@tanstack/react-query';
import { publishInvestmentViews } from '../actions/publish-views';

export type PublishViewsInput = {
  planning?: PlanningView;
  cashflow?: CashflowView;
  portfolio?: PortfolioView;
};

export function usePublishViews() {
  return useMutation({
    mutationFn: (input: PublishViewsInput) => publishInvestmentViews(input),
  });
}

'use client';

import type { MarketBudgets } from '@/features/assets';
import { InvestmentAllocation, InvestmentBreakdown } from '@/features/assets';
import { useCallback, useState } from 'react';
import {
  PlannerReadError,
  PlanTabSkeleton,
  usePlannerReads,
} from './planner-reads';

export function InvestingTab({ onOpenPlan }: { onOpenPlan: () => void }) {
  const { planner, snapshot, failed, retry } = usePlannerReads();
  const [budgets, setBudgets] = useState<MarketBudgets | null>(null);
  // useCallback justified: the breakdown notifies this from an effect keyed on it
  const onBudgets = useCallback(
    (next: MarketBudgets | null) => setBudgets(next),
    []
  );

  // The breakdown reads a zero amount as real, so it waits for the figures.
  if (planner === null)
    return failed ? (
      <PlannerReadError onRetry={retry} />
    ) : (
      <PlanTabSkeleton label="Loading investing" />
    );

  return (
    <div className="space-y-6">
      <InvestmentBreakdown
        investmentAmount={planner.investmentAmount}
        emergencyFundGoal={planner.emergencyFundGoal}
        warChestGoal={planner.warChestGoal}
        householdEarmark={planner.householdEarmark}
        snapshot={snapshot}
        onBudgetsChange={onBudgets}
        onOpenPlan={onOpenPlan}
      />
      <InvestmentAllocation budgets={budgets} />
    </div>
  );
}

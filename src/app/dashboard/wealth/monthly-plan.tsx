'use client';

import { QueryContent } from '@/components/widgets';
import type {
  MarketBudgets,
  PlannerValues,
  SnapshotData,
} from '@/features/assets';
import {
  InvestmentAllocation,
  InvestmentBreakdown,
  SalaryPlanner,
  usePlannerSettings,
} from '@/features/assets';
import { useExpenses } from '@/features/expenses';
import { useSalaryRecords } from '@/features/salary';
import { useCallback, useState } from 'react';

const EMPTY_PLAN: PlannerValues = {
  investmentAmount: 0,
  emergencyFundGoal: 0,
  warChestGoal: 0,
  householdEarmark: 0,
  expenses: 0,
  savingsAmt: 0,
  netAfterCpf: 0,
  bufferAmt: 0,
  budgetsMonthly: 0,
  goalsMonthly: 0,
  householdGoalsMonthlyByYear: [],
  householdGoalEnds: [],
  householdIncluded: false,
  expenseDriftPct: null,
  expensesOverridden: false,
  safetyRelease: null,
};

/**
 * The planner pieces share state (the planner publishes figures that the
 * investment breakdown and allocation consume), so they mount together and
 * only once the "Monthly plan" disclosure is opened.
 */
export function MonthlyPlan({
  snapshot,
  assetsReady,
}: {
  snapshot: SnapshotData | undefined;
  assetsReady: boolean;
}) {
  const { isError: salaryError, isPending: salaryPending } = useSalaryRecords();
  const { isSuccess: settingsReady } = usePlannerSettings();
  const { isSuccess: expensesReady } = useExpenses();
  const [plan, setPlan] = useState<PlannerValues>(EMPTY_PLAN);
  const [budgets, setBudgets] = useState<MarketBudgets | null>(null);

  // useCallback justified: stabilizes references passed to child useEffects that notify parent of derived state
  const onPlan = useCallback((values: PlannerValues) => setPlan(values), []);
  const onBudgets = useCallback(
    (next: MarketBudgets | null) => setBudgets(next),
    []
  );

  return (
    <div className="space-y-6">
      <SalaryPlanner
        isSnapshotReady={assetsReady}
        snapshot={snapshot}
        onPlannerValuesChange={onPlan}
      />
      <QueryContent
        ready={
          assetsReady &&
          !salaryPending &&
          !salaryError &&
          settingsReady &&
          expensesReady
        }
      >
        <InvestmentBreakdown
          investmentAmount={plan.investmentAmount}
          emergencyFundGoal={plan.emergencyFundGoal}
          warChestGoal={plan.warChestGoal}
          householdEarmark={plan.householdEarmark}
          snapshot={snapshot}
          onBudgetsChange={onBudgets}
        />
        <InvestmentAllocation budgets={budgets} />
      </QueryContent>
    </div>
  );
}

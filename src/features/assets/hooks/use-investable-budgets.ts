'use client';

import { useExpenses } from '@/features/expenses';
import { useHouseholdPlan } from '@/features/household';
import { useSalaryRecords } from '@/features/salary';
import { useState } from 'react';
import type { MarketBudgets } from '../lib/investment-math';
import {
  computePlannerFigures,
  DEFAULT_PLANNER_SETTINGS,
  plannerFormSettings,
} from '../lib/planner-figures';
import { calcRecentAvgExpense } from '../lib/salary-plan';
import { useExpensesOverrideAtMount } from './use-expenses-override';
import {
  loadCashAlloc,
  loadRatios,
  useInvestmentBudgets,
} from './use-investment-budgets';
import { usePlannerSettings } from './use-planner-settings';
import { useSnapshots } from './use-snapshots';

/**
 * The per-market budgets the planner shows, computed from saved data without the
 * planner on screen. Null until every input has loaded, and whenever there is no
 * investment amount, so a missing input never reads as zero.
 */
export function useInvestableBudgets(): MarketBudgets | null {
  const salary = useSalaryRecords();
  const settings = usePlannerSettings();
  const expenses = useExpenses();
  const snapshots = useSnapshots();
  const household = useHouseholdPlan();
  const override = useExpensesOverrideAtMount();
  const [now] = useState(() => new Date());
  // Read once like the breakdown card does; a later edit applies on the next load.
  const [ratios] = useState(loadRatios);
  const [cashAlloc] = useState(loadCashAlloc);

  const latest = snapshots.data?.reduce<
    NonNullable<typeof snapshots.data>[number] | undefined
  >(
    (current, snapshot) =>
      !current || snapshot.id > current.id ? snapshot : current,
    undefined
  );

  const figures =
    salary.isSuccess &&
    settings.isSuccess &&
    expenses.isSuccess &&
    household.isSuccess &&
    latest !== undefined
      ? computePlannerFigures({
          salary:
            salary.data.findLast((record) =>
              record.lines.some((line) => line.type === 'salary')
            )?.recurring ?? 0,
          expenses:
            override ??
            Math.round(calcRecentAvgExpense(expenses.data, now, 12).average),
          settings: plannerFormSettings(
            settings.data ?? DEFAULT_PLANNER_SETTINGS
          ),
          snapshot: latest,
          household: household.data.state === 'ready' ? household.data : null,
          now,
        })
      : null;

  const { breakdown, estimatesReady } = useInvestmentBudgets({
    investmentAmount: figures?.plan.investmentAmt ?? 0,
    emergencyFundGoal: figures?.plan.emergencyFundGoal ?? 0,
    warChestGoal: figures?.plan.warChestGoal ?? 0,
    householdEarmark: figures?.householdEarmark ?? 0,
    snapshot: latest,
    ratios,
    cashAlloc,
  });

  if (!figures || figures.plan.investmentAmt <= 0 || !estimatesReady) {
    return null;
  }
  return breakdown.budgets;
}

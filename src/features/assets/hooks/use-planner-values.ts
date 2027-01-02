'use client';

import { useExpenses } from '@/features/expenses';
import { useHouseholdPlan } from '@/features/household';
import { useSalaryRecords } from '@/features/salary';
import { useMemo, useState } from 'react';
import { EXPENSE_TREND_WINDOW_MONTHS } from '../constants';
import {
  plannerExpensesOverride,
  resolvePlannerExpenses,
} from '../lib/planner-expenses';
import {
  DEFAULT_PLANNER_SETTINGS,
  plannerFormSettings,
} from '../lib/planner-figures';
import { buildPlannerValues, type PlannerValues } from '../lib/planner-values';
import { calcRecentAvgExpense } from '../lib/salary-plan';
import type { SnapshotData } from '../types';
import { useExpensesChoice } from './use-expenses-override';
import { usePlannerSettings } from './use-planner-settings';

/**
 * The planner's figures from saved settings, computed without the planner on
 * screen. Null until every input has loaded and the snapshot read has settled
 * successfully (an account with no snapshots still gets figures); a failed household read counts as
 * settled so the figures appear without the household.
 */
export function usePlannerValues(
  snapshot: SnapshotData | undefined,
  snapshotReady: boolean
): PlannerValues | null {
  const salary = useSalaryRecords();
  const settings = usePlannerSettings();
  const expenses = useExpenses();
  const household = useHouseholdPlan();
  const { choice } = useExpensesChoice();
  const [now] = useState(() => new Date());

  // Cached data counts as loaded: a failed background refetch must not take
  // down figures that are already on screen.
  const salaryRecords = salary.data;
  const savedSettings = settings.data;
  const expenseRows = expenses.data;
  // `isError` clears while a failed read is retried, which would take the
  // figures, and anything open on them, off screen.
  const householdSettled = household.data !== undefined || household.isFetched;
  const householdInput =
    household.data && household.data.state === 'ready' ? household.data : null;

  const resolved = resolvePlannerExpenses(choice, expenseRows, now);

  const built =
    salaryRecords !== undefined &&
    savedSettings !== undefined &&
    expenseRows !== undefined &&
    householdSettled &&
    snapshotReady
      ? buildPlannerValues({
          salary:
            salaryRecords.findLast((record) =>
              record.lines.some((line) => line.type === 'salary')
            )?.recurring ?? 0,
          expenses: resolved.amount,
          settings: plannerFormSettings(
            savedSettings ?? DEFAULT_PLANNER_SETTINGS
          ),
          snapshot,
          household: householdInput,
          recentAvg: calcRecentAvgExpense(expenseRows, now, 12),
          recentShort: calcRecentAvgExpense(
            expenses.data,
            now,
            EXPENSE_TREND_WINDOW_MONTHS
          ),
          expensesOverride: plannerExpensesOverride(resolved),
          expenseBasis: resolved.basis,
          now,
        }).values
      : null;

  // Query data keeps its identity between renders, but the builder allocates
  // fresh arrays each time; keying on content keeps the result referentially
  // stable for memoized consumers.
  const key = built ? JSON.stringify(built) : null;
  return useMemo(
    () => (key === null ? null : (JSON.parse(key) as PlannerValues)),
    [key]
  );
}

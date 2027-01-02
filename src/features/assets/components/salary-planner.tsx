'use client';

import {
  HOUSEHOLD_PLAN_KEY,
  householdRecommendations,
  useHouseholdPlan,
  useUnlockHousehold,
  type HouseholdPlanInput,
} from '@/features/household';
import { useAmountVisibility } from '@/features/privacy';
import { formatSGD } from '@/lib/utils/currency';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { QueryContent } from '@/components/widgets';
import { useExpenses, type ExpenseData } from '@/features/expenses';
import { useSalaryRecords } from '@/features/salary';
import { PAGE_ROUTES } from '@/lib/constants/routes';
import { useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  DEFAULT_INSURANCE_PCT,
  EXPENSE_TREND_WINDOW_MONTHS,
} from '../constants';
import { useExpensesChoice } from '../hooks/use-expenses-override';
import { computeExpenseDriftPct } from '../hooks/use-freedom-inputs';
import {
  usePlannerSettings,
  useUpsertPlannerSettings,
} from '../hooks/use-planner-settings';
import { expenseTrend } from '../lib/expense-trend';
import {
  plannerExpensesOverride,
  resolvePlannerExpenses,
} from '../lib/planner-expenses';
import { DEFAULT_PLANNER_SETTINGS } from '../lib/planner-figures';
import { buildPlannerValues, type PlannerValues } from '../lib/planner-values';
import { safetyFundsPosition } from '../lib/safety-funds';
import {
  calcRecentAvgExpense,
  calcRecentInsuranceAvg,
  computeShortfallImpact,
  insuranceHintPct,
  shortfallImpactMonths,
  sumByCategory,
} from '../lib/salary-plan';
import type { PlannerSettingsData, SnapshotData } from '../types';
import { formatMonthLabel } from './freedom-format';
import { PlannerExpensesChoice } from './planner-expenses-choice';
import { PlannerHeadline } from './planner-headline';
import { HouseholdBreakdown, HouseholdNote } from './planner-household';
import { PlannerLines, type HouseholdRow } from './planner-lines';
import { PlannerSafetyFunds } from './planner-safety-funds';
import { PlannerSkeleton } from './planner-skeleton';
import { PLANNER_LINE_COLORS, PlannerSplitBar } from './planner-split-bar';

export type { PlannerValues };

interface SalaryPlannerProps {
  snapshot?: SnapshotData;
  isSnapshotReady?: boolean;
  onPlannerValuesChange?: (values: PlannerValues) => void;
}

// The plan is rebuilt every render, so arrays derived from it are re-identified
// only when their content changes; otherwise the publish effect would loop
// through the parent's state.
function useStableValue<T>(value: T): T {
  const key = JSON.stringify(value);
  return useMemo(() => JSON.parse(key) as T, [key]);
}

export function SalaryPlanner(props: SalaryPlannerProps) {
  const {
    data: salaryRecords,
    isLoading: salaryLoading,
    isError: salaryError,
    refetch: retrySalary,
  } = useSalaryRecords();
  const {
    data: savedSettings,
    isLoading: settingsLoading,
    isError: settingsError,
    refetch: retrySettings,
  } = usePlannerSettings();
  const {
    data: expenses,
    isLoading: expensesLoading,
    isError: expensesError,
    refetch: retryExpenses,
  } = useExpenses();

  const isLoading = salaryLoading || settingsLoading || expensesLoading;
  // Only a read with nothing to show is a failure: a failed refetch over cached
  // data must not hide the planner. A read can also be missing without loading
  // or failing (paused offline), and must not be planned on as empty.
  const isError =
    (salaryError && salaryRecords === undefined) ||
    (settingsError && savedSettings === undefined) ||
    (expensesError && expenses === undefined);
  const isMissing =
    salaryRecords === undefined ||
    savedSettings === undefined ||
    expenses === undefined;
  const statusContent = !isMissing ? null : isLoading || !isError ? (
    <PlannerSkeleton />
  ) : isError ? (
    <Card>
      <CardHeader>
        <CardTitle>Couldn&apos;t load your planner</CardTitle>
      </CardHeader>
      <CardContent>
        <Button
          onClick={() => {
            void retrySalary();
            void retrySettings();
            void retryExpenses();
          }}
        >
          Retry
        </Button>
      </CardContent>
    </Card>
  ) : null;

  const latestSalary = salaryRecords?.findLast((record) =>
    record.lines.some((line) => line.type === 'salary')
  );

  return (
    <>
      {statusContent}
      <QueryContent ready={!isMissing && props.isSnapshotReady !== false}>
        <SalaryPlannerInner
          {...props}
          salary={latestSalary?.recurring ?? 0}
          initialSettings={savedSettings ?? DEFAULT_PLANNER_SETTINGS}
          expenseRows={expenses}
        />
      </QueryContent>
    </>
  );
}

function SalaryPlannerInner({
  snapshot,
  onPlannerValuesChange,
  salary,
  initialSettings,
  expenseRows,
}: SalaryPlannerProps & {
  salary: number;
  initialSettings: PlannerSettingsData;
  expenseRows: ExpenseData[] | undefined;
}) {
  const { canReveal, getHideEpoch, mask } = useAmountVisibility();
  const upsertSettings = useUpsertPlannerSettings();
  const mutateRef = useRef(upsertSettings.mutate);
  useEffect(() => {
    mutateRef.current = upsertSettings.mutate;
  });

  const { choice, setChoice } = useExpensesChoice();
  const now = new Date();
  const resolved = resolvePlannerExpenses(choice, expenseRows, now);
  const expenses = resolved.amount;
  const recentAvg = calcRecentAvgExpense(expenseRows, now, 12);
  const recentShort = calcRecentAvgExpense(
    expenseRows,
    now,
    EXPENSE_TREND_WINDOW_MONTHS
  );
  const insuranceAvg = calcRecentInsuranceAvg(expenseRows, now, 12).average;

  const [settings, setSettings] = useState({
    emergencyMonths: initialSettings.emergencyMonths,
    warChestMonths: initialSettings.warChestMonths,
    titheEnabled: initialSettings.titheEnabled,
    tithePctInput: initialSettings.tithePct,
    allowanceEnabled: initialSettings.allowanceEnabled,
    allowancePctInput: initialSettings.allowancePct,
    expenseBufferPct: initialSettings.expenseBufferPct ?? 0,
    insurancePct: initialSettings.insurancePct ?? DEFAULT_INSURANCE_PCT,
  });
  const {
    emergencyMonths,
    warChestMonths,
    titheEnabled,
    tithePctInput,
    allowanceEnabled,
    allowancePctInput,
    expenseBufferPct,
    insurancePct,
  } = settings;
  const patchSettings = (patch: Partial<typeof settings>) =>
    setSettings((current) => ({ ...current, ...patch }));

  // Debounced auto-save using ref to avoid unstable dependency
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    },
    []
  );
  const isFirstRender = useRef(true);
  const autosaveData = useMemo<PlannerSettingsData>(
    () => ({
      emergencyMonths,
      warChestMonths,
      titheEnabled,
      tithePct: tithePctInput,
      allowanceEnabled,
      allowancePct: allowancePctInput,
      expenseBufferPct,
      insurancePct,
    }),
    [
      emergencyMonths,
      warChestMonths,
      titheEnabled,
      tithePctInput,
      allowanceEnabled,
      allowancePctInput,
      expenseBufferPct,
      insurancePct,
    ]
  );
  const debouncedSave = useCallback(
    (data: PlannerSettingsData) => {
      if (!canReveal()) return;
      const hideEpoch = getHideEpoch();
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(() => {
        if (canReveal() && getHideEpoch() === hideEpoch)
          mutateRef.current(data);
      }, 800);
    },
    [canReveal, getHideEpoch]
  );

  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    debouncedSave(autosaveData);
  }, [autosaveData, debouncedSave]);

  // Sends what is on screen now, which may be newer than what failed.
  const retrySave = () => {
    if (!canReveal()) return;
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    upsertSettings.mutate(autosaveData);
  };

  const planQuery = useHouseholdPlan();
  const planInput = planQuery.data;
  // A failed refetch keeps the cached plan, which is still what is deducted.
  // A retry puts a failed read back to pending, so "has settled once" is what
  // keeps its row in place.
  const householdFailed = planInput === undefined && planQuery.isFetched;
  const unlock = useUnlockHousehold();
  const queryClient = useQueryClient();
  const readyInput =
    planInput && planInput.state === 'ready' ? planInput : null;

  const currentSavings = snapshot
    ? sumByCategory(snapshot.entries, 'savings')
    : 0;
  const currentBonds = snapshot ? sumByCategory(snapshot.entries, 'bonds') : 0;
  const { plan, householdPlan, values } = buildPlannerValues({
    salary,
    expenses,
    settings: {
      emergencyMonths,
      warChestMonths,
      titheEnabled,
      tithePctInput,
      allowanceEnabled,
      allowancePctInput,
      expenseBufferPct,
      insurancePct,
    },
    snapshot,
    household: readyInput,
    recentAvg,
    recentShort,
    expensesOverride: plannerExpensesOverride(resolved),
    expenseBasis: resolved.basis,
    now,
  });
  const shortfall = plan.householdShortfallAmt;
  const recommendations =
    readyInput && householdPlan
      ? householdRecommendations(readyInput, householdPlan, {
          now,
          shortfallPerMonth: shortfall,
        })
      : [];

  const { netAfterCpf } = plan;
  const publishedValues = useStableValue(values);
  useEffect(() => {
    onPlannerValuesChange?.(publishedValues);
  }, [publishedValues, onPlannerValuesChange]);

  const { remaining } = safetyFundsPosition({
    savings: currentSavings,
    bonds: currentBonds,
    emergencyTarget: plan.emergencyFundGoal,
    warChestTarget: plan.warChestGoal,
  });

  const splitLines = (
    [
      ['expenses', 'Expenses', plan.expensesAmt],
      ['buffer', 'Buffer', plan.bufferAmt],
      ['insurance', 'Insurance', plan.insuranceAmt],
      ['tithe', 'Tithe', plan.titheAmt],
      ['allowance', 'Allowance', plan.allowanceAmt],
      ['household', 'Household', plan.householdAmt],
      ['savings', 'Savings', plan.savingsAmt],
      ['investment', 'Investing', plan.investmentAmt],
    ] as const
  ).map(([key, label, amount]) => ({
    key,
    label,
    amount,
    color: PLANNER_LINE_COLORS[key],
  }));

  const impactMonths = shortfallImpactMonths(
    householdPlan?.bindingMonths ?? null
  );
  const impact =
    shortfall > 0
      ? computeShortfallImpact({
          shortfallPerMonth: shortfall,
          monthsHorizon: impactMonths,
          currentSavings,
          expenses,
          emergencyMonths,
        })
      : null;

  const householdRow: HouseholdRow | null =
    readyInput && householdPlan
      ? {
          state: 'ready',
          panel: (
            <HouseholdBreakdown
              input={readyInput}
              plan={householdPlan}
              recommendations={recommendations}
              now={now}
            />
          ),
        }
      : planInput?.state === 'locked'
        ? {
            state: 'locked',
            pending: unlock.isPending,
            onUnlock: (abandonFocus) =>
              unlock.mutate(undefined, {
                // The unlock stays pending until the plan is read again.
                onSuccess: () => {
                  const read =
                    queryClient.getQueryData<HouseholdPlanInput>(
                      HOUSEHOLD_PLAN_KEY
                    );
                  if (read?.state === 'ready') return;
                  abandonFocus();
                  // The row falls back to Locked, which alone looks like
                  // nothing happened.
                  if (read?.state !== 'none')
                    toast.error(
                      'Household unlocked, but the plan could not be loaded. Try again.'
                    );
                },
                onError: () => {
                  abandonFocus();
                  toast.error(
                    'Unlock your personal vault first, then try again.'
                  );
                },
              }),
          }
        : householdFailed
          ? {
              state: 'failed',
              retrying: planQuery.isFetching,
              onRetry: (abandonFocus) =>
                void planQuery.refetch().then(({ data }) => {
                  if (data?.state !== 'ready') abandonFocus();
                }),
            }
          : null;

  return (
    <div className="grid items-start gap-4 lg:grid-cols-3">
      <Card className="min-w-0 lg:col-span-2">
        <CardContent className="space-y-4">
          <PlannerHeadline
            plan={plan}
            hasSalary={salary > 0}
            remaining={remaining}
            now={now}
            impact={impact}
            impactMonths={impactMonths}
            householdNote={
              <HouseholdNote
                loading={planInput === undefined && !householdFailed}
                input={planInput}
              />
            }
            beforeHousehold={
              householdRow?.state === 'locked' ||
              householdRow?.state === 'failed'
            }
            saveError={{ isError: upsertSettings.isError, onRetry: retrySave }}
          />
          {salary > 0 && (
            <>
              <PlannerSplitBar lines={splitLines} net={netAfterCpf} />
              <p
                className="text-muted-foreground text-xs"
                data-testid="planner-salary"
              >
                Salary {mask(formatSGD(salary))} · CPF{' '}
                {mask(formatSGD(salary - netAfterCpf))} · take-home{' '}
                {mask(formatSGD(netAfterCpf))}{' '}
                <Link
                  href={PAGE_ROUTES.INCOME}
                  className="hover:text-foreground underline underline-offset-2"
                >
                  From your latest salary record
                </Link>
              </p>
              <PlannerLines
                plan={plan}
                values={{
                  titheEnabled,
                  tithePctInput,
                  allowanceEnabled,
                  allowancePctInput,
                  expenseBufferPct,
                  insurancePct,
                }}
                onChange={patchSettings}
                premiumsPct={insuranceHintPct(insuranceAvg, netAfterCpf)}
                expensesReason={{
                  chosen: typeof choice === 'number' ? 'own' : choice,
                  effective: resolved.basis,
                  monthsWithSpend: resolved.monthsWithSpend,
                  trend: expenseTrend(
                    computeExpenseDriftPct({
                      override: null,
                      recentAvg,
                      recentShort,
                    })
                  ),
                  hasExpenses: recentAvg.monthsUsed > 0,
                }}
                expensesPanel={
                  <PlannerExpensesChoice
                    avg12={Math.round(resolved.avg12)}
                    avg3={Math.round(resolved.avg3)}
                    ownAmount={typeof choice === 'number' ? choice : null}
                    chosen={typeof choice === 'number' ? 'own' : choice}
                    effective={resolved.basis}
                    onChange={setChoice}
                  />
                }
                household={householdRow}
                remaining={remaining}
              />
            </>
          )}
        </CardContent>
      </Card>

      <div className="min-w-0 space-y-4">
        <Card>
          <CardContent>
            <PlannerSafetyFunds
              savings={currentSavings}
              bonds={currentBonds}
              emergencyTarget={plan.emergencyFundGoal}
              warChestTarget={plan.warChestGoal}
              emergencyMonths={emergencyMonths}
              warChestMonths={warChestMonths}
              onChange={patchSettings}
              snapshotMonthLabel={
                snapshot ? formatMonthLabel(snapshot.id) : null
              }
            />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

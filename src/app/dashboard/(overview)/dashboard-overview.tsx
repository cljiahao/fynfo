'use client';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { PageHeader } from '@/components/widgets';
import type { PlannerValues } from '@/features/assets';
import {
  EMPTY_PLANNER_VALUES,
  FirstRecordPrompt,
  FreedomCard,
  SalaryPlanner,
  usePlannerSettings,
  useSnapshots,
} from '@/features/assets';
import { useTrades } from '@/features/equity';
import { useExpenses } from '@/features/expenses';
import { LatestRecords, OverviewReadProvider } from '@/features/overview';
import { ReviewMonthCard } from '@/features/review';
import { useSalaryRecords } from '@/features/salary';
import { useCallback, useState } from 'react';
import { HomeAddMenu } from './home-add-menu';

export function DashboardOverview({
  reviewOpen = false,
}: {
  reviewOpen?: boolean;
}) {
  return (
    <OverviewReadProvider>
      <DashboardOverviewContent reviewOpen={reviewOpen} />
    </OverviewReadProvider>
  );
}

function DashboardOverviewContent({ reviewOpen }: { reviewOpen: boolean }) {
  const {
    data: snapshots,
    isPending: assetsPending,
    isError: assetsError,
    refetch: retryAssets,
  } = useSnapshots();
  const {
    data: salaryRecords,
    isPending: salaryPending,
    isError: salaryError,
    refetch: retrySalary,
  } = useSalaryRecords();
  const {
    data: expenses,
    isSuccess: expensesReady,
    isError: expensesError,
    refetch: retryExpenses,
  } = useExpenses();
  const { data: trades, isSuccess: tradesReady } = useTrades();
  const settings = usePlannerSettings();

  const [plannerValues, setPlannerValues] =
    useState<PlannerValues>(EMPTY_PLANNER_VALUES);
  // The freedom card waits for the planner's first publish so it never flashes
  // an empty-expenses state before the real figures arrive.
  const [plannerReady, setPlannerReady] = useState(false);

  // useCallback justified: stabilizes references passed to child useEffects that notify parent of derived state
  const handlePlannerValuesChange = useCallback((values: PlannerValues) => {
    setPlannerValues(values);
    setPlannerReady(true);
  }, []);

  const latest = (snapshots ?? []).reduce<
    NonNullable<typeof snapshots>[number] | undefined
  >(
    (current, snapshot) =>
      !current || snapshot.id > current.id ? snapshot : current,
    undefined
  );

  return (
    <div className="max-w-site mx-auto w-full space-y-6 px-4 py-6 sm:px-6 sm:py-8">
      <PageHeader
        title="Dashboard"
        description="Overview of your financial health"
        action={<HomeAddMenu />}
      />

      {!assetsPending &&
        !assetsError &&
        !salaryPending &&
        !salaryError &&
        expensesReady &&
        tradesReady &&
        snapshots?.length === 0 &&
        salaryRecords?.length === 0 &&
        expenses?.length === 0 &&
        trades?.length === 0 && <FirstRecordPrompt />}

      <LatestRecords
        snapshots={snapshots}
        salary={salaryRecords}
        expenses={expenses}
        assetsState={
          assetsError ? 'error' : assetsPending ? 'loading' : 'ready'
        }
        salaryState={
          salaryError ? 'error' : salaryPending ? 'loading' : 'ready'
        }
        expensesState={
          expensesError ? 'error' : expensesReady ? 'ready' : 'loading'
        }
        retryAssets={() => void retryAssets()}
        retrySalary={() => void retrySalary()}
        retryExpenses={() => void retryExpenses()}
      />

      {/* The freedom figure is derived from the planner's published values,
          and only that component computes them. It stays mounted but unseen;
          the visible planner lives on Wealth. */}
      <div hidden>
        <SalaryPlanner
          isSnapshotReady={!assetsPending && !assetsError}
          snapshot={latest}
          onPlannerValuesChange={handlePlannerValuesChange}
        />
      </div>

      {!plannerReady && (salaryError || expensesError || settings.isError) && (
        <Card>
          <CardHeader>
            <CardTitle>Freedom projection unavailable</CardTitle>
          </CardHeader>
          <CardContent>
            <Button
              variant="outline"
              onClick={() => {
                if (salaryError) void retrySalary();
                if (expensesError) void retryExpenses();
                if (settings.isError) void settings.refetch();
              }}
            >
              Retry
            </Button>
          </CardContent>
        </Card>
      )}

      {plannerReady && (
        <FreedomCard planner={plannerValues} snapshot={latest} />
      )}

      <ReviewMonthCard defaultOpen={reviewOpen} />
    </div>
  );
}

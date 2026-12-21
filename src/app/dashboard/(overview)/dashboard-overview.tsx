'use client';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { PageHeader } from '@/components/widgets';
import {
  FreedomCard,
  FreedomCardSkeleton,
  usePlannerSettings,
  usePlannerValues,
  useSnapshots,
} from '@/features/assets';
import { useExpenses } from '@/features/expenses';
import { OnboardingChecklist } from '@/features/onboarding';
import { LatestRecords, OverviewReadProvider } from '@/features/overview';
import { useSalaryRecords } from '@/features/salary';
import { PAGE_ROUTES } from '@/lib/constants/routes';
import Link from 'next/link';
import { incomeHref } from '../income/income-views';
import { spendingHref } from '../spending/spending-views';
import { HomeAddMenu } from './home-add-menu';

export function DashboardOverview() {
  return (
    <OverviewReadProvider>
      <DashboardOverviewContent />
    </OverviewReadProvider>
  );
}

function DashboardOverviewContent() {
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
  const settings = usePlannerSettings();

  const latest = (snapshots ?? []).reduce<
    NonNullable<typeof snapshots>[number] | undefined
  >(
    (current, snapshot) =>
      !current || snapshot.id > current.id ? snapshot : current,
    undefined
  );
  const plannerValues = usePlannerValues(
    latest,
    !assetsPending && !assetsError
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
        snapshots &&
        salaryRecords &&
        expenses && (
          <OnboardingChecklist
            items={[
              {
                id: 'snapshot',
                label: 'Add your first snapshot',
                href: `${PAGE_ROUTES.WEALTH}?add=snapshot`,
                done: snapshots.length > 0,
              },
              {
                id: 'salary',
                label: 'Add your first salary record',
                href: incomeHref({ add: true }),
                done: salaryRecords.length > 0,
              },
              {
                id: 'expense',
                label: 'Add your first expense',
                href: spendingHref({ add: 'manual' }),
                done: expenses.length > 0,
              },
            ]}
          />
        )}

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

      {plannerValues === null &&
        (salaryError || expensesError || settings.isError) && (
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

      {plannerValues === null &&
        !(assetsError || salaryError || expensesError || settings.isError) && (
          <FreedomCardSkeleton />
        )}

      {plannerValues !== null && (
        <FreedomCard planner={plannerValues} snapshot={latest} />
      )}

      <p className="text-sm">
        <Link
          href={PAGE_ROUTES.PLAN}
          className="font-medium underline underline-offset-4"
        >
          Open your plan
        </Link>
      </p>
    </div>
  );
}

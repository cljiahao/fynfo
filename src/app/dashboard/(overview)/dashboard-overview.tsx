'use client';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { PageHeader, PageViews } from '@/components/widgets';
import {
  FreedomSummaryLine,
  usePlannerSettings,
  usePlannerValues,
  useSnapshots,
} from '@/features/assets';
import { useExpenses } from '@/features/expenses';
import { OnboardingChecklist } from '@/features/onboarding';
import { LatestRecords, OverviewReadProvider } from '@/features/overview';
import { useSalaryRecords } from '@/features/salary';
import { PAGE_ROUTES } from '@/lib/constants/routes';
import { useSearchParams } from 'next/navigation';
import { incomeHref } from '../income/income-views';
import { spendingHref } from '../spending/spending-views';
import { FreedomTab } from './freedom-tab';
import { HomeAddMenu } from './home-add-menu';
import {
  HOME_VIEWS,
  homeHref,
  parseHomeView,
  type HomeView,
} from './home-views';
import { InvestingTab } from './investing-tab';
import { MonthlyPlanTab } from './monthly-plan-tab';
import { latestSnapshot } from './planner-reads';

const VIEW_LABELS: Record<HomeView, string> = {
  overview: 'Overview',
  plan: 'Monthly plan',
  investing: 'Investing',
  freedom: 'Freedom',
};

// The History API, not the router: a navigation would repeat every server read
// behind this page. Next keeps useSearchParams in step with it.
function openView(view: HomeView) {
  window.history.replaceState(null, '', homeHref(view));
}

export function DashboardOverview() {
  return (
    <OverviewReadProvider>
      <HomeViews />
    </OverviewReadProvider>
  );
}

function HomeViews() {
  const view = parseHomeView(useSearchParams().get('view'));
  const content: Record<HomeView, React.ReactNode> = {
    overview: <OverviewTab />,
    plan: <MonthlyPlanTab />,
    investing: <InvestingTab onOpenPlan={() => openView('plan')} />,
    freedom: <FreedomTab />,
  };

  return (
    <div className="max-w-site mx-auto w-full space-y-6 px-4 py-6 sm:px-6 sm:py-8">
      <PageHeader
        title="Dashboard"
        description="Overview of your financial health"
        action={<HomeAddMenu />}
      />
      <PageViews
        label="Home views"
        value={view}
        onValueChange={(next) => openView(parseHomeView(next))}
        views={HOME_VIEWS.map((id) => ({
          id,
          label: VIEW_LABELS[id],
          content: content[id],
        }))}
      />
    </div>
  );
}

function OverviewTab() {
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

  const latest = latestSnapshot(snapshots);
  const plannerValues = usePlannerValues(
    latest,
    !assetsPending && !assetsError
  );

  return (
    <>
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
                label: 'Add your first monthly balance',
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
          <Skeleton
            role="status"
            aria-label="Loading financial freedom"
            className="h-12 rounded-xl"
          />
        )}

      {plannerValues !== null && (
        <FreedomSummaryLine
          planner={plannerValues}
          snapshot={latest}
          onOpen={() => openView('freedom')}
        />
      )}
    </>
  );
}

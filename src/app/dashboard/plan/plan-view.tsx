'use client';

import { DashboardError } from '@/components/layout/dashboard-error';
import { PageHeader, PageViews } from '@/components/widgets';
import {
  FreedomCard,
  FreedomCardSkeleton,
  usePlannerValues,
  useSnapshots,
} from '@/features/assets';
import { useRouter, useSearchParams } from 'next/navigation';
import { PlannerSection } from '../settings/_sections/planner-section';
import { MonthlyPlan } from './monthly-plan';
import { PlanSkeleton } from './plan-skeleton';
import { parsePlanView, PLAN_VIEWS, planHref } from './plan-views';

const VIEW_LABELS: Record<(typeof PLAN_VIEWS)[number], string> = {
  monthly: 'Monthly plan',
  freedom: 'Freedom',
  assumptions: 'Assumptions',
};

function FreedomTab({
  snapshot,
  ready,
}: {
  snapshot: Parameters<typeof usePlannerValues>[0];
  ready: boolean;
}) {
  const planner = usePlannerValues(snapshot, ready);
  return planner === null ? (
    <FreedomCardSkeleton />
  ) : (
    <FreedomCard planner={planner} snapshot={snapshot} />
  );
}

export function PlanView() {
  const router = useRouter();
  const params = useSearchParams();
  const view = parsePlanView(params.get('view'));
  const { data: snapshots, isLoading, isError, refetch } = useSnapshots();

  if (isLoading) return <PlanSkeleton />;
  if (isError) return <DashboardError reset={() => void refetch()} />;

  const latest = snapshots?.[snapshots.length - 1];

  return (
    <div className="max-w-site mx-auto w-full space-y-6 px-4 py-6 sm:px-6 sm:py-8">
      <PageHeader
        title="Plan"
        description="Your monthly allocation, your path to financial freedom and the assumptions behind both"
      />

      <PageViews
        label="Plan views"
        value={view}
        onValueChange={(next) =>
          router.replace(planHref(parsePlanView(next)), { scroll: false })
        }
        views={[
          {
            id: 'monthly',
            label: VIEW_LABELS.monthly,
            content: <MonthlyPlan snapshot={latest} assetsReady />,
          },
          {
            id: 'freedom',
            label: VIEW_LABELS.freedom,
            content: <FreedomTab snapshot={latest} ready />,
          },
          {
            id: 'assumptions',
            label: VIEW_LABELS.assumptions,
            content: <PlannerSection />,
          },
        ]}
      />
    </div>
  );
}

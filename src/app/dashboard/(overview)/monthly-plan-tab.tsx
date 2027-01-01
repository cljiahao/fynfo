'use client';

import {
  PlannerSkeleton,
  SalaryPlanner,
  useSnapshots,
} from '@/features/assets';
import { latestSnapshot, PlannerReadError } from './planner-reads';

export function MonthlyPlanTab() {
  const { data, isError, refetch } = useSnapshots();

  if (data === undefined)
    return isError ? (
      <PlannerReadError onRetry={() => void refetch()} />
    ) : (
      <PlannerSkeleton label="Loading monthly plan" />
    );

  // The planner shows its own loading and retry states for its other reads.
  return <SalaryPlanner isSnapshotReady snapshot={latestSnapshot(data)} />;
}

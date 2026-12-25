'use client';

import { FreedomCard, FreedomCardSkeleton } from '@/features/assets';
import { PlannerReadError, usePlannerReads } from './planner-reads';

export function FreedomTab() {
  const { planner, snapshot, failed, retry } = usePlannerReads();

  if (planner === null)
    return failed ? (
      <PlannerReadError onRetry={retry} />
    ) : (
      <FreedomCardSkeleton />
    );

  return <FreedomCard planner={planner} snapshot={snapshot} />;
}

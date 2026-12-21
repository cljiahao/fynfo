import { Suspense } from 'react';
import { PlanSkeleton } from './plan-skeleton';
import { PlanView } from './plan-view';

export default function PlanPage() {
  return (
    <Suspense fallback={<PlanSkeleton />}>
      <PlanView />
    </Suspense>
  );
}

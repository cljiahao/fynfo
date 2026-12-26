import { HydrationReady } from '@/lib/page-hydration';
import { Suspense } from 'react';
import { IncomeSkeleton } from './income-skeleton';
import { IncomeView } from './income-view';

export default function IncomePage() {
  return (
    <Suspense fallback={<IncomeSkeleton />}>
      <IncomeView />
      <HydrationReady />
    </Suspense>
  );
}

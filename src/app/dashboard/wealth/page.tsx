import { HydrationReady } from '@/lib/page-hydration';
import { Suspense } from 'react';
import { WealthSkeleton } from './wealth-skeleton';
import { WealthView } from './wealth-view';

export default function WealthPage() {
  return (
    <Suspense fallback={<WealthSkeleton />}>
      <WealthView />
      <HydrationReady />
    </Suspense>
  );
}

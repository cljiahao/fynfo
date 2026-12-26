'use client';

import { Skeleton } from '@/components/ui/skeleton';
import dynamic from 'next/dynamic';

/** Reserves the card's height while the salary and expense reads or the chart code load. */
export function TakeHomeChartSkeleton() {
  return (
    <Skeleton
      role="status"
      aria-label="Loading take-home vs spending"
      className="h-[438px] w-full rounded-xl sm:h-[394px]"
    />
  );
}

// Lazy boundary so recharts loads in its own chunk, client-side only.
export const TakeHomeChart = dynamic(
  () => import('./take-home-chart-content').then((m) => m.TakeHomeChart),
  { ssr: false, loading: TakeHomeChartSkeleton }
);

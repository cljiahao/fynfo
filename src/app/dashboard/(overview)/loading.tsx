import { Skeleton } from '@/components/ui/skeleton';
import { TakeHomeChartSkeleton } from '@/features/overview';

export default function DashboardLoading() {
  return (
    <div className="max-w-site mx-auto w-full space-y-6 px-4 py-6 sm:px-6 sm:py-8">
      <div className="flex flex-col items-start gap-4 sm:flex-row sm:justify-between">
        <div className="min-w-0">
          <Skeleton className="h-8 w-48 sm:h-9" />
          <Skeleton className="mt-1 h-5 w-64" />
        </div>
        <Skeleton className="h-9 w-36 shrink-0" />
      </div>

      {/* Same height as the tab row, so the bar does not shift on arrival. */}
      <div className="flex gap-1 overflow-hidden border-b px-1 pt-1 pb-3">
        {['w-24', 'w-32', 'w-24', 'w-24'].map((width, i) => (
          <Skeleton key={i} className={`h-9 shrink-0 ${width}`} />
        ))}
      </div>

      <div className="space-y-4">
        <Skeleton className="h-6 w-32" />
        <div className="grid gap-6 sm:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="space-y-2 border-b pb-5">
              <Skeleton className="h-5 w-20" />
              <Skeleton className="h-8 w-32" />
              <Skeleton className="h-5 w-24" />
            </div>
          ))}
        </div>
      </div>

      <TakeHomeChartSkeleton />
    </div>
  );
}

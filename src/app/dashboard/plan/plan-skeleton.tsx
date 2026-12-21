import { Skeleton } from '@/components/ui/skeleton';

// Rendered by both loading.tsx (RSC navigation) and the page's client loading branch.
export function PlanSkeleton() {
  return (
    <div className="max-w-site mx-auto w-full space-y-6 px-4 py-6 sm:px-6 sm:py-8">
      <div>
        <Skeleton className="h-9 w-32" />
        <Skeleton className="mt-2 h-5 w-72" />
      </div>
      <Skeleton className="h-9 w-80" />
      <Skeleton className="h-[320px] rounded-xl" />
    </div>
  );
}

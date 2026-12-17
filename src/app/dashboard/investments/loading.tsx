import { Skeleton } from '@/components/ui/skeleton';

export default function InvestmentsLoading() {
  return (
    <div className="max-w-site mx-auto w-full space-y-8 px-4 py-6 sm:px-6 sm:py-8">
      <Skeleton className="h-9 w-48" />
      <div className="space-y-3">
        <Skeleton className="h-5 w-40" />
        <Skeleton className="h-24 w-full rounded-xl" />
        <Skeleton className="h-24 w-full rounded-xl" />
      </div>
    </div>
  );
}

import { Skeleton } from '@/components/ui/skeleton';

export default function ApiCallersLoading() {
  return (
    <div className="max-w-content mx-auto w-full space-y-6 px-4 py-6 sm:px-6 sm:py-8">
      <div>
        <Skeleton className="h-9 w-40" />
        <Skeleton className="mt-2 h-5 w-96 max-w-full" />
      </div>
      <Skeleton className="h-48 w-full rounded-xl" />
    </div>
  );
}

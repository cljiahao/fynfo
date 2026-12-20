import { Skeleton } from '@/components/ui/skeleton';

// Matches the link, figure and line rows of a loaded At a glance column.
export function GlanceSkeleton({ source }: { source: string }) {
  return (
    <div role="status" aria-label={`Loading ${source}`} className="space-y-2">
      <Skeleton className="h-5 w-20" />
      <Skeleton className="h-8 w-32" />
      <Skeleton className="h-5 w-24" />
    </div>
  );
}

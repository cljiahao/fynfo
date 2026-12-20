import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

// Reserves the collapsed FreedomCard footprint so the review card below does
// not jump when the projection arrives.
export function FreedomCardSkeleton() {
  return (
    <Card role="status" aria-label="Loading financial freedom">
      <CardHeader>
        <CardTitle>Financial freedom</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-1">
          <Skeleton className="h-5 w-3/4" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-2/3" />
        </div>
        <Skeleton className="h-8 w-28" />
      </CardContent>
    </Card>
  );
}

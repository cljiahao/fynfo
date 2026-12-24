import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

// Reserves the top of the open FreedomCard (summary and assumptions) while the
// projection loads.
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
        <div className="space-y-2">
          <h3 className="text-sm font-medium">Your assumptions</h3>
          <Skeleton className="h-4 w-full" />
          <div className="grid gap-3 sm:grid-cols-3">
            {[0, 1, 2].map((field) => (
              <div key={field} className="space-y-1">
                <Skeleton className="h-4 w-2/3" />
                <Skeleton className="h-9 w-full" />
                <Skeleton className="h-4 w-full" />
              </div>
            ))}
          </div>
          <Skeleton className="h-8 w-32" />
        </div>
      </CardContent>
    </Card>
  );
}

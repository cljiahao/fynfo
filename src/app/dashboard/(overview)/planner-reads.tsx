'use client';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import {
  usePlannerSettings,
  usePlannerValues,
  useSnapshots,
} from '@/features/assets';
import { useExpenses } from '@/features/expenses';
import { useSalaryRecords } from '@/features/salary';

export function latestSnapshot<T extends { id: string }>(
  snapshots: T[] | undefined
): T | undefined {
  return (snapshots ?? []).reduce<T | undefined>(
    (current, snapshot) =>
      !current || snapshot.id > current.id ? snapshot : current,
    undefined
  );
}

/**
 * Planner figures for the tabs that have no planner on screen. `failed` means a
 * read has nothing to show; a failed refetch over cached data is not one.
 */
export function usePlannerReads() {
  const snapshots = useSnapshots();
  const salary = useSalaryRecords();
  const settings = usePlannerSettings();
  const expenses = useExpenses();
  const snapshot = latestSnapshot(snapshots.data);
  const planner = usePlannerValues(snapshot, snapshots.data !== undefined);
  const unread = [snapshots, salary, settings, expenses].filter(
    (read) => read.isError && read.data === undefined
  );
  return {
    planner,
    snapshot,
    failed: unread.length > 0,
    retry: () => unread.forEach((read) => void read.refetch()),
  };
}

export function PlannerReadError({ onRetry }: { onRetry: () => void }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Couldn&apos;t load your figures</CardTitle>
      </CardHeader>
      <CardContent>
        <Button variant="outline" onClick={onRetry}>
          Retry
        </Button>
      </CardContent>
    </Card>
  );
}

export function PlanTabSkeleton({ label }: { label: string }) {
  return (
    <Skeleton
      role="status"
      aria-label={label}
      className="h-[320px] rounded-xl"
    />
  );
}

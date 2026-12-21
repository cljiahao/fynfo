'use client';

import { DashboardError } from '@/components/layout/dashboard-error';
import { Skeleton } from '@/components/ui/skeleton';
import { SectionHeader } from '@/components/widgets';
import { useJournalTimeline } from '../hooks/use-journal-timeline';
import { TimelineList } from './timeline-list';

export function JournalTab() {
  const { data, isLoading, isError, refetch } = useJournalTimeline();

  return (
    <div className="space-y-4">
      <SectionHeader
        title="Journal"
        description="Plans, sell flags and verdicts written by your investment tools"
      />
      {isLoading ? (
        <div className="space-y-2" aria-busy="true">
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-20 w-full" />
        </div>
      ) : isError || !data ? (
        <DashboardError
          compact
          title="The journal is unavailable"
          reset={() => void refetch()}
        />
      ) : (
        <TimelineList events={data} />
      )}
    </div>
  );
}

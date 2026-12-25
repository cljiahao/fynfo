'use client';

import { DashboardError } from '@/components/layout/dashboard-error';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { SectionHeader } from '@/components/widgets';
import { useState } from 'react';
import type { TimelineEvent } from '../actions/journal-group';
import { useJournalTimeline } from '../hooks/use-journal-timeline';
import { formatEventDate, latestDecision } from '../lib/decision-view';
import { DecisionCard } from './decision-card';
import { JournalPayload } from './journal-fields';
import { TimelineList } from './timeline-list';

function Unreadable({ event }: { event: TimelineEvent }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-3 rounded-md border p-3 text-sm">
      <p>The latest decision could not be summarised</p>
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        Details
      </Button>
      {open && <JournalPayload payload={event.payload} />}
    </div>
  );
}

function ToDo({ events }: { events: readonly TimelineEvent[] }) {
  const latest = latestDecision(events, new Date());
  switch (latest.kind) {
    case 'todo':
      return (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {latest.decisions.map((decision, i) => (
            <DecisionCard key={`${latest.event.id}-${i}`} decision={decision} />
          ))}
        </div>
      );
    case 'unreadable':
      return <Unreadable key={latest.event.id} event={latest.event} />;
    case 'nothing':
      return <p className="text-sm">Nothing to do this week.</p>;
    case 'stale':
      return (
        <p className="text-sm">
          No decision in the last 7 days. The last one was on{' '}
          {formatEventDate(latest.event.occurredAt)}.
        </p>
      );
    case 'none':
      return <p className="text-sm">No decision in the last 7 days</p>;
  }
}

export function JournalTab() {
  const { data, isLoading, isError, refetch } = useJournalTimeline();

  return (
    <div className="space-y-4">
      <SectionHeader
        title="Decisions"
        description="What to do this week, and past decisions"
      />
      {isLoading ? (
        <div className="space-y-2" aria-busy="true">
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-20 w-full" />
        </div>
      ) : isError || !data ? (
        <DashboardError
          compact
          title="Decisions are unavailable"
          reset={() => void refetch()}
        />
      ) : data.length === 0 ? (
        <TimelineList events={data} />
      ) : (
        <>
          <section className="space-y-3" aria-label="To do">
            <SectionHeader title="To do" level="subsection" />
            <ToDo events={data} />
          </section>
          <section className="space-y-3" aria-label="Past decisions">
            <SectionHeader title="Past decisions" level="subsection" />
            <TimelineList events={data} />
          </section>
        </>
      )}
    </div>
  );
}

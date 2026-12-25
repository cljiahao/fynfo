'use client';

import { PaginationControls } from '@/components/widgets';
import { useAmountVisibility } from '@/features/privacy';
import { useId, useState } from 'react';
import type { TimelineEvent } from '../actions/journal-group';
import {
  formatEventDate,
  parseDecisions,
  payloadTicker,
  sortNewestFirst,
  type DecisionView,
} from '../lib/decision-view';
import { DecisionDetail } from './decision-card';
import { JournalPayload } from './journal-fields';

const EVENT_LABELS: Record<TimelineEvent['eventType'], string> = {
  plan: 'Plan',
  sell_flag: 'Sell flag',
  verdict: 'Verdict',
  decision: 'Decision',
};

const PAGE_SIZE = 10;

function EntryRow({ event }: { event: TimelineEvent }) {
  const { mask } = useAmountVisibility();
  const [open, setOpen] = useState(false);
  const detailId = useId();
  const decisions = parseDecisions(event);

  const summarise = (all: readonly DecisionView[]) => {
    const actions = all.filter((d) => d.verb !== null);
    if (actions.length > 0) {
      return actions.map((d) => `${d.verb} ${mask(d.ticker)}`).join(', ');
    }
    const words = [...new Set(all.map((d) => mask(d.action)))].join(', ');
    return words ? `No action (${words})` : 'No action';
  };

  const ticker = event.eventType === 'decision' ? null : payloadTicker(event);
  const title = decisions
    ? summarise(decisions)
    : [EVENT_LABELS[event.eventType], ticker && mask(ticker)]
        .filter(Boolean)
        .join(' ');

  return (
    <li className="rounded-md border text-sm">
      <button
        type="button"
        className="flex w-full items-start gap-3 p-3 text-left"
        aria-expanded={open}
        aria-controls={open ? detailId : undefined}
        onClick={() => setOpen((v) => !v)}
      >
        <time
          dateTime={event.occurredAt}
          className="text-muted-foreground shrink-0"
        >
          {formatEventDate(event.occurredAt)}
        </time>
        <span className="min-w-0 flex-1 font-medium break-words">{title}</span>
        <span className="text-muted-foreground shrink-0">Details</span>
      </button>
      {open && (
        <div id={detailId} className="space-y-3 border-t p-3">
          <p className="text-muted-foreground break-words">
            From {event.caller}
          </p>
          {decisions ? (
            decisions.map((decision, i) => (
              <DecisionDetail key={i} decision={decision} />
            ))
          ) : (
            <JournalPayload payload={event.payload} />
          )}
        </div>
      )}
    </li>
  );
}

interface Props {
  events: readonly TimelineEvent[];
}

export function TimelineList({ events }: Props) {
  const [page, setPage] = useState(0);
  if (events.length === 0) {
    return (
      <p className="text-muted-foreground text-sm">
        No decisions yet. They appear here once your investment tools write
        them.
      </p>
    );
  }
  // A refresh can shorten the list below the page being read.
  const current = Math.min(page, Math.ceil(events.length / PAGE_SIZE) - 1);
  const shown = sortNewestFirst(events).slice(
    current * PAGE_SIZE,
    (current + 1) * PAGE_SIZE
  );
  return (
    <div className="space-y-3">
      <ul className="space-y-2">
        {shown.map((event) => (
          <EntryRow key={event.id} event={event} />
        ))}
      </ul>
      {events.length > PAGE_SIZE && (
        <PaginationControls
          pageSizes={[PAGE_SIZE]}
          page={current}
          pageSize={PAGE_SIZE}
          total={events.length}
          itemLabel="record"
          onPageChange={setPage}
          onPageSizeChange={() => {}}
        />
      )}
    </div>
  );
}

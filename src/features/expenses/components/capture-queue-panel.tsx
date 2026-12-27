'use client';

import { Button } from '@/components/ui/button';
import { ConfirmDeleteDialog } from '@/components/widgets';
import { useAmountVisibility } from '@/features/privacy';
import { formatSGD } from '@/lib/utils/currency';
import { format } from 'date-fns/format';
import { parseISO } from 'date-fns/parseISO';
import { useState } from 'react';
import type { CaptureQueueEntry } from '../lib/capture-queue';

function shortDate(at: string): string {
  return format(parseISO(at.slice(0, 10)), 'd MMM');
}

interface CaptureQueuePanelProps {
  entries: CaptureQueueEntry[];
  locked: boolean;
  retrying: boolean;
  droppedCount: number;
  onRetry: (key: string) => void;
  onDiscard: (key: string) => void;
  onDiscardAll: () => void;
}

export function CaptureQueuePanel({
  entries,
  locked,
  retrying,
  droppedCount,
  onRetry,
  onDiscard,
  onDiscardAll,
}: CaptureQueuePanelProps) {
  const { mask } = useAmountVisibility();
  // An entry's key asks about that entry, 'all' about the whole queue. An entry
  // that a retry saves meanwhile closes its own question.
  const [asking, setAsking] = useState<string | null>(null);
  const target = entries.find((entry) => entry.key === asking);
  const askingAll = asking === 'all' && entries.length > 0;
  if (entries.length === 0 && droppedCount === 0) return null;
  return (
    <section
      className="bg-card max-w-md space-y-3 rounded-xl border p-5"
      aria-label="Pending captures"
    >
      {entries.length > 0 && (
        <>
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold">
              Pending captures ({entries.length})
            </h2>
            <Button
              variant="ghost"
              size="sm"
              disabled={retrying}
              onClick={() => setAsking('all')}
            >
              Discard all
            </Button>
          </div>
          <p className="text-muted-foreground text-xs">
            {locked
              ? 'Unlock your vault to save these.'
              : 'These retry when you are online. Kept on this device for 7 days.'}
          </p>
          <ul className="space-y-2">
            {entries.map((entry) => (
              <li
                key={entry.key}
                className="flex items-center justify-between gap-2 text-sm"
              >
                <span className="min-w-0 truncate">
                  {/* Always SGD: a foreign tap is queued with the SGD amount typed for it. */}
                  {entry.merchant} {mask(formatSGD(entry.amountCents / 100))}{' '}
                  <span className="text-muted-foreground">
                    {shortDate(entry.at)}
                  </span>
                </span>
                <span className="flex shrink-0 gap-1">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={locked || retrying}
                    onClick={() => onRetry(entry.key)}
                  >
                    Retry now
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={retrying}
                    onClick={() => setAsking(entry.key)}
                  >
                    Discard
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      {droppedCount > 0 && (
        <p role="status" className="text-destructive text-xs">
          {droppedCount} pending capture{droppedCount === 1 ? ' was' : 's were'}{' '}
          rejected and removed.
        </p>
      )}
      <ConfirmDeleteDialog
        open={target !== undefined || askingAll}
        onOpenChange={(open) => {
          if (!open) setAsking(null);
        }}
        title={
          askingAll ? 'Discard all pending captures?' : 'Discard this capture?'
        }
        description={
          target
            ? `${target.merchant} on ${shortDate(target.at)} has not been saved. Discarding removes it from this device.`
            : 'None of these have been saved. Discarding removes them from this device.'
        }
        confirmLabel="Discard"
        isPending={false}
        disabled={retrying}
        onConfirm={() => {
          if (target) onDiscard(target.key);
          else onDiscardAll();
          setAsking(null);
        }}
      />
    </section>
  );
}

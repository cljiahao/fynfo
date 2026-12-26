'use client';

import { Button } from '@/components/ui/button';
import { formatAmount } from '@/lib/utils/currency';
import type { CaptureQueueEntry } from '../lib/capture-queue';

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
              onClick={onDiscardAll}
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
                  {entry.merchant} {formatAmount(entry.amountCents / 100)}{' '}
                  <span className="text-muted-foreground">
                    {entry.at.slice(0, 10)}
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
                    onClick={() => onDiscard(entry.key)}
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
    </section>
  );
}

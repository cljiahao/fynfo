'use client';

import { Button } from '@/components/ui/button';
import { useAmountVisibility } from '@/features/privacy';
import type { useStatementSave } from '../hooks/use-statement-save';

interface CapturedMatchSummaryProps {
  save: ReturnType<typeof useStatementSave>;
}

export function CapturedMatchSummary({ save }: CapturedMatchSummaryProps) {
  const { hidden, canReveal } = useAmountVisibility();
  const items = save.autoMatched;
  if (hidden || items.length === 0) return null;
  return (
    <details className="bg-muted/40 rounded-md border p-3 text-sm">
      <summary className="cursor-pointer font-medium">
        {items.length} row{items.length === 1 ? '' : 's'} auto-matched to Apple
        Pay captures
      </summary>
      <p className="text-muted-foreground mt-2">
        These rows are not saved: the captured expense is already your record.
      </p>
      <ul className="mt-2 divide-y">
        {items.map(({ row, match }) => (
          <li
            key={row.id}
            className="flex flex-wrap items-center justify-between gap-2 py-2"
          >
            <span className="min-w-0 break-words">
              {row.date} · {row.description} · SGD {row.amount}
              <span className="text-muted-foreground">
                {' '}
                matched capture: {match.item}
              </span>
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={save.busy || save.locked(row.id)}
              aria-label={`Undo auto-match for ${row.description}`}
              onClick={() => canReveal() && save.undoCaptured(row.id)}
            >
              Undo
            </Button>
          </li>
        ))}
      </ul>
    </details>
  );
}

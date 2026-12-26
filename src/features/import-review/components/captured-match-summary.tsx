'use client';

import { Button } from '@/components/ui/button';
import { useAmountVisibility } from '@/features/privacy';
import { amountFromText } from '@/lib/amount-text';
import { formatSGDCode } from '@/lib/utils/currency';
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
        {items.length} already saved, skipped
      </summary>
      <p className="text-muted-foreground mt-2">
        These rows are not saved again: the expense you already have stays your
        record.
      </p>
      <ul className="mt-2 divide-y">
        {items.map(({ row, match }) => (
          <li
            key={row.id}
            className="flex flex-wrap items-center justify-between gap-2 py-2"
          >
            <span className="min-w-0 break-words">
              {row.date} · {row.description} ·{' '}
              {formatSGDCode(amountFromText(row.amount))}
              <span className="text-muted-foreground">
                {' '}
                matches saved: {match.item}
              </span>
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={save.busy || save.locked(row.id)}
              aria-label={`Undo skip for ${row.description}`}
              onClick={() => canReveal() && save.undoAutoMatch(row.id)}
            >
              Undo
            </Button>
          </li>
        ))}
      </ul>
    </details>
  );
}

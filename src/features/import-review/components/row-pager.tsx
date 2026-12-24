import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { ChevronLeft, ChevronRight } from 'lucide-react';

interface RowPagerProps {
  /** Plural noun for what is counted, e.g. "Rows". */
  noun: string;
  className?: string;
  from: number;
  to: number;
  total: number;
  previousLabel: string;
  nextLabel: string;
  disabled: boolean;
  atStart: boolean;
  atEnd: boolean;
  onPrevious: () => void;
  onNext: () => void;
}

export function RowPager({
  noun,
  className,
  from,
  to,
  total,
  previousLabel,
  nextLabel,
  disabled,
  atStart,
  atEnd,
  onPrevious,
  onNext,
}: RowPagerProps) {
  return (
    <div
      className={cn('flex items-center justify-between gap-2 py-2', className)}
    >
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={disabled || atStart}
        onClick={onPrevious}
      >
        <ChevronLeft aria-hidden="true" />
        <span className="sr-only sm:not-sr-only">{previousLabel}</span>
      </Button>
      <span className="text-sm tabular-nums" aria-live="polite">
        {noun} {from}–{to} of {total}
      </span>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={disabled || atEnd}
        onClick={onNext}
      >
        <span className="sr-only sm:not-sr-only">{nextLabel}</span>
        <ChevronRight aria-hidden="true" />
      </Button>
    </div>
  );
}

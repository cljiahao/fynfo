'use client';

import { useAmountVisibility } from '@/features/privacy';
import { formatAmount } from '@/lib/utils/currency';
import { ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { IMPORT_REVIEW_COPY } from '../constants';

interface ReadySectionProps {
  controlId: string;
  count: number;
  totalCents: number;
  /** Lines in the section that Save would leave out. */
  unticked: number;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}

export function ReadySection({
  controlId,
  count,
  totalCents,
  unticked,
  open,
  onToggle,
  children,
}: ReadySectionProps) {
  const { mask } = useAmountVisibility();
  return (
    <div className="border-b">
      <button
        type="button"
        id={`${controlId}-ready`}
        aria-expanded={open}
        className="focus-visible:ring-ring/50 flex min-h-11 w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm font-medium outline-none focus-visible:ring-[3px]"
        onClick={onToggle}
      >
        <ChevronRight
          aria-hidden="true"
          className={open ? 'size-4 rotate-90' : 'size-4'}
        />
        <span className="tabular-nums">
          {IMPORT_REVIEW_COPY.ready} ({count} · SGD{' '}
          {mask(formatAmount(totalCents / 100))})
        </span>
        {unticked > 0 && (
          <span className="text-muted-foreground font-normal tabular-nums">
            {IMPORT_REVIEW_COPY.notTicked(mask(unticked))}
          </span>
        )}
      </button>
      {open && children}
    </div>
  );
}

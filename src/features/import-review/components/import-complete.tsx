'use client';

import { Button } from '@/components/ui/button';
import { DialogClose } from '@/components/ui/dialog';
import { useAmountVisibility } from '@/features/privacy';
import { formatAmount } from '@/lib/utils/currency';
import { CircleCheck } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { IMPORT_REVIEW_COPY, STATEMENT_BANKS } from '../constants';
import type { useStatementSave } from '../hooks/use-statement-save';
import type { StatementBank, StatementPeriod } from '../types';
import { UnmatchedCaptures } from './unmatched-captures';

interface ImportCompleteProps {
  save: ReturnType<typeof useStatementSave>;
  bank: StatementBank;
  period: StatementPeriod;
  remaining: number;
  /** Lines that still need the owner and were left out of this save. */
  notImported: number;
  onBack: () => void;
  onAnother: () => void;
}

export function ImportComplete({
  save,
  bank,
  period,
  remaining,
  notImported,
  onBack,
  onAnother,
}: ImportCompleteProps) {
  const { mask } = useAmountVisibility();
  const done = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    done.current?.focus();
  }, []);
  const count = Object.keys(save.attempts).length;
  const bankLabel = STATEMENT_BANKS.find(
    (entry) => entry.value === bank
  )?.label;
  return (
    <section
      aria-labelledby="import-complete-title"
      className="flex min-h-0 flex-1 flex-col items-center justify-center gap-6 text-center"
    >
      <CircleCheck className="text-gain size-12" aria-hidden="true" />
      <div className="space-y-2">
        <h3 id="import-complete-title" className="text-xl font-semibold">
          {count} expense{count === 1 ? '' : 's'} saved
        </h3>
        <p className="text-muted-foreground text-sm tabular-nums">
          SGD {mask(formatAmount(save.savedTotal))} from your {bankLabel}{' '}
          statement, {period.from} to {period.to}.
        </p>
        {notImported > 0 && (
          <p className="text-warning-strong text-sm">
            {IMPORT_REVIEW_COPY.wereNotImported(notImported)}
          </p>
        )}
        {save.autoMatched.length > 0 && (
          <p className="text-muted-foreground text-sm">
            {save.autoMatched.length} row
            {save.autoMatched.length === 1 ? '' : 's'} already saved and
            skipped.
          </p>
        )}
        {(save.kept > 0 || save.skipped > 0) && (
          <p className="text-muted-foreground text-sm">
            Possible duplicates: {save.kept} kept, {save.skipped} skipped.
          </p>
        )}
      </div>
      <UnmatchedCaptures groups={save.unmatchedCaptures} />
      <div className="flex flex-wrap justify-center gap-2">
        <DialogClose asChild>
          <Button ref={done} type="button">
            Done
          </Button>
        </DialogClose>
        <Button type="button" variant="outline" onClick={onAnother}>
          Import another statement
        </Button>
        {notImported > 0 ? (
          <Button type="button" variant="ghost" onClick={onBack}>
            Back to {notImported === 1 ? 'that line' : 'those lines'}
          </Button>
        ) : (
          remaining > 0 && (
            <Button
              type="button"
              variant="ghost"
              onClick={save.dismissComplete}
            >
              Back to {remaining} unsaved row{remaining === 1 ? '' : 's'}
            </Button>
          )
        )}
      </div>
    </section>
  );
}

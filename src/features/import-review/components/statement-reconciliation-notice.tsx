'use client';

import { Button } from '@/components/ui/button';
import { useAmountVisibility } from '@/features/privacy';
import { formatAmount, formatSGDCode } from '@/lib/utils/currency';
import { IMPORT_REVIEW_COPY } from '../constants';
import type { StatementReconciliation } from '../lib/statement-guards';

const amount = (cents: number) => formatAmount(Math.abs(cents) / 100);
const sgd = (cents: number) => formatSGDCode(Math.abs(cents) / 100);

/** One line saying how the parsed lines compare with the bank's printed total. */
export function StatementReconciliationNotice({
  reconciliation,
  rowNumber,
  onGoToRow,
}: {
  reconciliation: StatementReconciliation;
  rowNumber: (rowId: string) => number;
  onGoToRow: (rowId: string) => void;
}) {
  const { hidden, mask } = useAmountVisibility();
  if (reconciliation.status !== 'mismatch')
    return (
      <p role="status" className="text-muted-foreground shrink-0 px-3 text-sm">
        {reconciliation.status === 'matched'
          ? IMPORT_REVIEW_COPY.totalMatches
          : IMPORT_REVIEW_COPY.totalMissing}
      </p>
    );
  const difference = reconciliation.mismatches.reduce(
    (sum, mismatch) => sum + Math.abs(mismatch.differenceCents),
    0
  );
  return (
    <div
      role="alert"
      className="border-warning bg-warning-subtle text-warning-strong max-h-28 shrink-0 space-y-1 overflow-y-auto rounded-md border p-3 text-sm"
    >
      <p className="font-medium">
        {IMPORT_REVIEW_COPY.totalDiffers(mask(amount(difference)))}
      </p>
      <p>
        {reconciliation.scanned
          ? IMPORT_REVIEW_COPY.scannedMismatch
          : IMPORT_REVIEW_COPY.textMismatch}
      </p>
      {!hidden && (
        <ul className="tabular-nums">
          {reconciliation.mismatches.map((mismatch, index) => (
            <li key={`${index}-${mismatch.totalCents}-${mismatch.parsedCents}`}>
              Statement {sgd(mismatch.totalCents)}, rows{' '}
              {sgd(mismatch.parsedCents)}: difference{' '}
              {mismatch.differenceCents < 0 ? '-' : '+'}
              {sgd(mismatch.differenceCents)}{' '}
              <Button
                type="button"
                variant="link"
                size="sm"
                className="h-auto p-0 text-inherit"
                aria-label={`Go to row ${rowNumber(mismatch.targetRowId)}`}
                onClick={() => onGoToRow(mismatch.targetRowId)}
              >
                Go to row
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

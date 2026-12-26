'use client';

import { Button } from '@/components/ui/button';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { IMPORT_SAVE_LIMIT } from '@/features/expenses';
import { useAmountVisibility } from '@/features/privacy';
import { formatSGDCode } from '@/lib/utils/currency';
import { Info } from 'lucide-react';
import { IMPORT_REVIEW_COPY } from '../constants';
import type { useStatementSave } from '../hooks/use-statement-save';

type SaveReview = ReturnType<typeof useStatementSave>;

const plural = (count: number, noun: string) =>
  `${count} ${noun}${count === 1 ? '' : 's'}`;

interface ImportActionBarProps {
  save: SaveReview;
  eligibleCount: number;
  onSelectAll: () => void;
  /** OCR rows whose total does not reconcile: no bulk selection. */
  selectAllBlocked?: boolean;
  /** The list shows only the lines that need the owner. */
  byException?: boolean;
  checking?: boolean;
  /** Lines that still need the owner and are not ticked. */
  notImported?: number;
  /** Ready lines that did not fit in the batch. */
  leftOut?: number;
}

/** One primary action for the current step, with the reason beside it. */
export function ImportActionBar({
  save,
  eligibleCount,
  onSelectAll,
  selectAllBlocked = false,
  byException = false,
  checking = false,
  notImported = 0,
  leftOut = 0,
}: ImportActionBarProps) {
  const { hidden } = useAmountVisibility();
  const attempts = Object.values(save.attempts);
  const notStarted = attempts.filter(
    (attempt) => attempt.status === 'not_started'
  ).length;
  const selected = save.selection.length;

  let status: string;
  let action: { label: string; run: () => void; disabled?: boolean };
  if (attempts.some((attempt) => attempt.status === 'unconfirmed')) {
    status =
      'Some saves are unconfirmed. Check saved expenses before going on.';
    action = { label: 'Check saved expenses', run: () => void save.check() };
  } else if (attempts.some((attempt) => attempt.status === 'conflict')) {
    status =
      'A saved record changed elsewhere. Review it in the outcome list; saving is paused for this review.';
    action = { label: 'Saving paused', run: () => {}, disabled: true };
  } else if (notStarted > 0) {
    status = `${plural(notStarted, 'expense')} in this batch not sent yet.`;
    action = {
      label: `Continue saving ${notStarted}`,
      run: save.continueBatch,
    };
  } else if (selected === 0 && checking) {
    status = IMPORT_REVIEW_COPY.checkingStatus;
    action = { label: 'Save expenses', run: () => {}, disabled: true };
  } else if (selected === 0 && byException && eligibleCount === 0) {
    status = IMPORT_REVIEW_COPY.decideFirst;
    action = { label: 'Save expenses', run: () => {}, disabled: true };
  } else if (selected === 0) {
    status = selectAllBlocked
      ? 'Parsed rows do not match the statement total. Select rows one at a time after checking them.'
      : eligibleCount
        ? 'Select the expenses to import.'
        : 'No expenses left to select in this view.';
    action = {
      label:
        eligibleCount > IMPORT_SAVE_LIMIT
          ? `Select next ${IMPORT_SAVE_LIMIT} expenses`
          : `Select all ${plural(eligibleCount, 'expense')}`,
      run: onSelectAll,
      disabled: eligibleCount === 0 || selectAllBlocked,
    };
  } else if (selected > IMPORT_SAVE_LIMIT) {
    status = `Select up to ${IMPORT_SAVE_LIMIT} purchases at a time to continue.`;
    action = { label: 'Too many selected', run: () => {}, disabled: true };
  } else if (!save.ready) {
    status =
      'A selected row cannot be saved yet. Fix the details marked on it, or deselect it.';
    action = { label: 'Fix selected rows', run: () => {}, disabled: true };
  } else if (save.awaitingAmend > 0) {
    status = `Edit the ${plural(save.awaitingAmend, 'row')} you marked for editing before saving.`;
    action = {
      label: `Save ${plural(selected, 'expense')}`,
      run: () => {},
      disabled: true,
    };
  } else {
    status = save.duplicateCount
      ? `Ready. ${plural(save.duplicateCount, 'selected row')} flagged as a possible duplicate; compare it with its source line if unsure.`
      : 'Ready to save.';
    action = {
      label: `Save ${plural(selected, 'expense')}`,
      run: () => void save.save(),
    };
  }

  return (
    <div className="bg-background flex shrink-0 flex-wrap items-center justify-between gap-3 border-t pt-3">
      <div className="min-w-0 flex-1 space-y-0.5">
        {!hidden && (
          <p className="text-sm font-medium tabular-nums">
            {selected} selected · {formatSGDCode(save.total)}
          </p>
        )}
        <p
          role="status"
          aria-live="polite"
          className="text-muted-foreground text-sm"
        >
          {hidden ? 'Show amounts to continue.' : status}
        </p>
        {!hidden && notImported > 0 && (
          <p className="text-warning-strong text-sm">
            {IMPORT_REVIEW_COPY.notImported(notImported)}
          </p>
        )}
        {!hidden && leftOut > 0 && (
          <p className="text-muted-foreground text-sm">
            {IMPORT_REVIEW_COPY.leftOut(leftOut)}
          </p>
        )}
        {!hidden && save.message && (
          <p role="status" className="text-muted-foreground text-xs">
            {save.message}
          </p>
        )}
      </div>
      <div className="flex items-center gap-1">
        <Popover>
          <PopoverTrigger asChild>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label="About transaction selection"
            >
              <Info className="size-4" />
            </Button>
          </PopoverTrigger>
          <PopoverContent className="text-sm">
            Purchases are checked for duplicates automatically. Repayments are
            hidden here. Refunds can be reviewed but are not added as expenses.
            Larger selections are saved in automatic groups.
          </PopoverContent>
        </Popover>
        {save.checkState === 'failed' && (
          <Button
            type="button"
            variant="outline"
            disabled={hidden || save.busy}
            onClick={() => void save.compare()}
          >
            Retry duplicate check
          </Button>
        )}
        {selected > 0 && (
          <Button
            type="button"
            variant="ghost"
            disabled={hidden || save.busy}
            onClick={save.clearSelection}
          >
            Clear selection
          </Button>
        )}
        <Button
          type="button"
          disabled={hidden || save.busy || action.disabled}
          onClick={action.run}
        >
          {action.label}
        </Button>
      </div>
    </div>
  );
}

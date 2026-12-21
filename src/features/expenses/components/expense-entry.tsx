'use client';

import { Button } from '@/components/ui/button';
import { StatementReview } from '@/features/import-review';
import { MerchantRulesButton } from '@/features/merchant-rules';
import { useAmountVisibility } from '@/features/privacy';
import { useIsMutating, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { getExpenses } from '../actions/expense-actions';
import { EXPENSE_KEY } from '../constants';
import {
  ExpenseQuickAdd,
  type ExpenseQuickAddHandle,
} from './expense-quick-add';
import { ExpenseTable } from './expense-table';

export type ExpenseAddMode = 'manual' | 'import';

/**
 * The open add panel sits above the page views so it stays reachable from any
 * tab, and the views receive the Transactions table to place. The add panels
 * stay mounted while closed so a half-typed draft survives closing.
 */
export function ExpenseEntry({
  renderViews = (transactions) => transactions,
  add,
  onAddChange,
}: {
  renderViews?: (transactions: ReactNode) => ReactNode;
  add: ExpenseAddMode | null;
  onAddChange: (next: ExpenseAddMode | null) => void;
}) {
  const { hidden, canReveal, getHideEpoch } = useAmountVisibility();
  const lifetime = useRef({ active: true });
  useEffect(() => {
    const instance = { active: true };
    lifetime.current = instance;
    return () => {
      instance.active = false;
    };
  }, []);
  const quickAdd = useRef<ExpenseQuickAddHandle>(null);
  const queryClient = useQueryClient();
  const pendingWrites = useIsMutating();
  const pendingReuse = useRef<Parameters<
    ExpenseQuickAddHandle['requestReuse']
  > | null>(null);
  const manualHeading = useRef<HTMLHeadingElement>(null);
  const importHeading = useRef<HTMLHeadingElement>(null);
  // Reuse focuses its own field, so the heading only takes focus for plain opens.
  useEffect(() => {
    if (!add || pendingReuse.current) return;
    const heading = add === 'manual' ? manualHeading : importHeading;
    heading.current?.focus();
    heading.current?.scrollIntoView?.({ block: 'start' });
  }, [add]);
  useEffect(() => {
    if (add !== 'manual' || !pendingReuse.current) return;
    const request = pendingReuse.current;
    pendingReuse.current = null;
    quickAdd.current?.requestReuse(...request);
  }, [add]);
  const [reuseAvailable, setReuseAvailable] = useState(true);
  // A saving or failed reuse must stay on screen until it resolves.
  const manualOpen = add === 'manual' || !reuseAvailable;
  return (
    <>
      <section
        hidden={!manualOpen}
        aria-label="Add expense"
        className="space-y-3 rounded-lg border p-4"
      >
        <h2
          ref={manualHeading}
          tabIndex={-1}
          className="text-lg font-semibold outline-none"
        >
          Add expense
        </h2>
        <ExpenseQuickAdd
          ref={quickAdd}
          onReturnToSource={(origin) => {
            onAddChange(null);
            origin.focus();
          }}
          onReuseAvailabilityChange={setReuseAvailable}
          readSavedExpenses={async () => {
            if (!canReveal()) throw new Error('Review unavailable');
            const instance = lifetime.current;
            const readEpoch = getHideEpoch();
            const records = await getExpenses();
            if (
              !instance.active ||
              !canReveal() ||
              getHideEpoch() !== readEpoch
            )
              throw new Error('Review unavailable');
            return records;
          }}
          onSavedExpensesRead={(records) => {
            if (
              lifetime.current.active &&
              canReveal() &&
              queryClient.isMutating() === 0
            )
              queryClient.setQueryData(EXPENSE_KEY, records);
          }}
        />
        <Button
          variant="ghost"
          disabled={!reuseAvailable}
          onClick={() => onAddChange(null)}
        >
          Close
        </Button>
      </section>
      <section
        hidden={add !== 'import' || manualOpen}
        aria-label="Import statement"
        className="space-y-3 rounded-lg border p-4"
      >
        <h2
          ref={importHeading}
          tabIndex={-1}
          className="text-lg font-semibold outline-none"
        >
          Import statement
        </h2>
        <p className="text-sm">
          Upload a bank PDF, check the extracted expenses, then save.
        </p>
        <div className="flex flex-wrap gap-2">
          <StatementReview triggerLabel="Choose bank PDF" />
          <MerchantRulesButton />
          <Button variant="ghost" onClick={() => onAddChange(null)}>
            Close
          </Button>
        </div>
      </section>
      {renderViews(
        <ExpenseTable
          onReuse={
            hidden || pendingWrites || !reuseAvailable
              ? undefined
              : (expense, origin) => {
                  if (add === 'manual')
                    quickAdd.current?.requestReuse(expense, origin);
                  else {
                    pendingReuse.current = [expense, origin];
                    onAddChange('manual');
                  }
                }
          }
        />
      )}
    </>
  );
}

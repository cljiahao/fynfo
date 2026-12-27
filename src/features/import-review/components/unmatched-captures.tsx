'use client';

import { Button } from '@/components/ui/button';
import { ConfirmDeleteDialog } from '@/components/widgets';
import {
  deleteExpense,
  EXPENSE_KEY,
  type ExpenseData,
} from '@/features/expenses';
import { useAmountVisibility } from '@/features/privacy';
import { formatAmount } from '@/lib/utils/currency';
import { QueryClientContext } from '@tanstack/react-query';
import { format } from 'date-fns/format';
import { parseISO } from 'date-fns/parseISO';
import { useContext, useState } from 'react';
import type { UnmatchedCaptures as UnmatchedGroups } from '../lib/saved-matches';

interface UnmatchedCapturesProps {
  groups: UnmatchedGroups;
}

export function UnmatchedCaptures({ groups }: UnmatchedCapturesProps) {
  const { canReveal, mask } = useAmountVisibility();
  const client = useContext(QueryClientContext);
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [asking, setAsking] = useState<ExpenseData | null>(null);
  const unmatched = groups.unmatched.filter(({ id }) => !gone.has(id));
  const maybeNotPosted = groups.maybeNotPosted.filter(
    ({ id }) => !gone.has(id)
  );
  if (unmatched.length + maybeNotPosted.length === 0) return null;

  function dismiss(id: string) {
    setGone((current) => new Set(current).add(id));
  }
  async function remove(id: string) {
    if (!canReveal() || busyId) return;
    setBusyId(id);
    setError('');
    try {
      await deleteExpense(id);
      dismiss(id);
      void client?.invalidateQueries({ queryKey: EXPENSE_KEY });
    } catch {
      setError('That capture could not be deleted. Try again.');
    } finally {
      setBusyId(null);
    }
  }
  function list(items: ExpenseData[]) {
    return (
      <ul className="divide-y text-left">
        {items.map((expense) => (
          <li
            key={expense.id}
            className="flex flex-wrap items-center justify-between gap-2 py-2"
          >
            <span className="min-w-0 break-words tabular-nums">
              {expense.date.slice(0, 10)} · {expense.item} · SGD{' '}
              {mask(formatAmount(expense.amount))}
            </span>
            <span className="flex gap-1">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busyId !== null}
                onClick={() => dismiss(expense.id)}
              >
                Keep
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busyId !== null}
                aria-label={`Delete capture ${expense.item}`}
                onClick={() => {
                  if (canReveal()) setAsking(expense);
                }}
              >
                Delete
              </Button>
            </span>
          </li>
        ))}
      </ul>
    );
  }
  return (
    <section
      aria-label="Captures without a statement row"
      className="w-full max-w-xl space-y-4 rounded-md border p-4 text-sm"
    >
      {unmatched.length > 0 && (
        <div className="space-y-2">
          <h4 className="font-medium">
            {unmatched.length} capture{unmatched.length === 1 ? '' : 's'} had no
            matching statement row
          </h4>
          <p className="text-muted-foreground text-left">
            Possible causes: declined or reversed, a pre-authorisation with a
            different amount, or a foreign-currency payment. Keep leaves it as
            an expense.
          </p>
          {list(unmatched)}
        </div>
      )}
      {maybeNotPosted.length > 0 && (
        <div className="space-y-2">
          <h4 className="font-medium">
            {maybeNotPosted.length} capture
            {maybeNotPosted.length === 1 ? '' : 's'} may not have posted yet
          </h4>
          <p className="text-muted-foreground text-left">
            These are from the last days of the statement period and may appear
            on the next statement.
          </p>
          {list(maybeNotPosted)}
        </div>
      )}
      {error && (
        <p role="alert" className="text-destructive text-left">
          {error}
        </p>
      )}
      <ConfirmDeleteDialog
        open={asking !== null}
        onOpenChange={(open) => {
          if (!open) setAsking(null);
        }}
        title="Delete this expense?"
        description={
          asking &&
          `${asking.item} on ${format(parseISO(asking.date.slice(0, 10)), 'd MMM')} will be deleted from your expenses. This cannot be undone.`
        }
        isPending={busyId !== null}
        onConfirm={async () => {
          if (asking) await remove(asking.id);
          setAsking(null);
        }}
      />
    </section>
  );
}

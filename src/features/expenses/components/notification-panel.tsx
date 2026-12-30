'use client';

import { Button } from '@/components/ui/button';
import { ConfirmDeleteDialog } from '@/components/widgets';
import { RuleSuggestionsLine } from '@/features/merchant-rules';
import { useAmountVisibility } from '@/features/privacy';
import { spendingExpenseHref } from '@/lib/constants/routes';
import { formatSGD } from '@/lib/utils/currency';
import { format } from 'date-fns/format';
import { parseISO } from 'date-fns/parseISO';
import Link from 'next/link';
import { useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { EXPENSE_TYPE_LABELS } from '../constants';
import { useExpenses } from '../hooks/use-expenses';
import { recentCaptures, type CaptureHeldEntry } from '../lib/capture-inbox';
import { useCaptureInboxState } from './capture-inbox';
import { heldTapAmount, heldTapName, HeldTapRow } from './held-tap-row';

const HEADING = 'text-muted-foreground px-4 pt-3 pb-1 text-xs font-medium';
const NOTE = 'text-muted-foreground px-4 py-2 text-sm';

function SavedList({
  counted,
  onOpen,
}: {
  counted: readonly string[];
  onOpen: () => void;
}) {
  const { mask } = useAmountVisibility();
  const { expensesReadable } = useCaptureInboxState();
  // Disabled until hydration: the page may already carry these records.
  const { data, isError, isFetching, refetch } = useExpenses({
    enabled: expensesReadable,
  });
  const [openedAt] = useState(() => Date.now());

  if (!data)
    return isError && !isFetching ? (
      <div role="alert" className="flex items-center justify-between px-4 py-2">
        <p className="text-sm">Could not load saved taps.</p>
        <Button variant="outline" size="sm" onClick={() => void refetch()}>
          Try again
        </Button>
      </div>
    ) : (
      <p className={NOTE}>Loading saved taps…</p>
    );

  const saved = recentCaptures(data, openedAt, counted);
  if (saved.length === 0)
    return <p className={NOTE}>No taps saved in the last 7 days.</p>;

  const open = (event: MouseEvent) => {
    // A modified click opens another tab, so this panel stays.
    if (event.metaKey || event.ctrlKey || event.shiftKey) return;
    onOpen();
  };

  return (
    <ul className="divide-y">
      {saved.map((expense) => (
        <li key={expense.id}>
          <Link
            href={spendingExpenseHref(expense.id)}
            onClick={open}
            className="hover:bg-accent focus-visible:bg-accent block min-h-11 px-4 py-2 text-sm"
          >
            <span className="block font-medium break-words">
              {expense.item}
            </span>
            <span className="text-muted-foreground block">
              {`${mask(formatSGD(expense.amount))} · ${format(
                parseISO(expense.date.slice(0, 10)),
                'd MMM'
              )} · ${EXPENSE_TYPE_LABELS[expense.type]}`}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function SuggestedRules({ onOpen }: { onOpen: () => void }) {
  const { hidden } = useAmountVisibility();
  const { expensesReadable } = useCaptureInboxState();
  const { data } = useExpenses({ enabled: expensesReadable });
  // Waits for hydration and visible amounts, so no rulebook is read before then.
  if (hidden || !expensesReadable || !data) return null;
  return <RuleSuggestionsLine expenses={data} onOpen={onOpen} />;
}

/** Mounted only while the panel is open, so nothing is read before the bell is pressed. */
export function NotificationPanel({
  counted,
  onOpenRow,
}: {
  /** Ids the badge counted for this opening; listed whatever their age. */
  counted: readonly string[];
  onOpenRow: () => void;
}) {
  const { mask } = useAmountVisibility();
  const { held, wasReset, checked, checkFailed, busy, errorId, add, discard } =
    useCaptureInboxState();
  const [discarding, setDiscarding] = useState<CaptureHeldEntry | null>(null);
  const amount = discarding && heldTapAmount(discarding);
  const heading = useRef<HTMLHeadingElement>(null);
  const discardedId = useRef<string | null>(null);
  const heldCount = useRef(held.length);

  // A row that goes takes its focused button with it, which drops focus to the body
  // behind this modal panel. The confirm dialog handles its own close.
  useLayoutEffect(() => {
    const removed = held.length < heldCount.current;
    heldCount.current = held.length;
    if (!removed || discarding) return;
    const active = document.activeElement;
    // Nothing useful is focused when it is the body or the panel around the heading.
    if (!active || active.contains(heading.current)) heading.current?.focus();
  }, [held, discarding]);

  return (
    <>
      <h2
        ref={heading}
        tabIndex={-1}
        className="border-b px-4 py-3 text-sm font-semibold"
      >
        Notifications
      </h2>
      {!checked && <p className={NOTE}>Checking for new taps…</p>}
      {/* Add can find the reset while this panel covers the page's own warning. */}
      {wasReset && (
        <p role="alert" className="px-4 py-2 text-sm">
          Background capture was reset. See the warning on the page.
        </p>
      )}
      {checkFailed && (
        <p role="alert" className={NOTE}>
          Could not check for new taps. They wait for the next try.
        </p>
      )}
      {held.length > 0 && (
        <section aria-label="Needs you" className="border-b">
          <h3 className={HEADING}>Needs you</h3>
          <ul className="divide-y">
            {held.map((entry) => (
              <HeldTapRow
                key={entry.id}
                entry={entry}
                busy={busy.has(entry.id)}
                failed={errorId === entry.id}
                onAdd={(sgdAmount) => void add(entry.id, sgdAmount)}
                onDiscard={() => {
                  discardedId.current = entry.id;
                  setDiscarding(entry);
                }}
              />
            ))}
          </ul>
        </section>
      )}
      <SuggestedRules onOpen={onOpenRow} />
      <section aria-label="Saved">
        <h3 className={HEADING}>Saved</h3>
        <SavedList counted={counted} onOpen={onOpenRow} />
      </section>
      <ConfirmDeleteDialog
        open={discarding !== null}
        onOpenChange={(open) => {
          if (!open) setDiscarding(null);
        }}
        title="Discard this tap?"
        description={
          discarding
            ? `${heldTapName(discarding)}${amount ? `, ${mask(amount)},` : ''} will not be saved. This cannot be undone.`
            : ''
        }
        confirmLabel="Discard"
        onCloseAutoFocus={(event) => {
          // Cancel and a failed discard keep the row, so focus returns to its button.
          if (held.some((entry) => entry.id === discardedId.current)) return;
          event.preventDefault();
          heading.current?.focus();
        }}
        isPending={discarding !== null && busy.has(discarding.id)}
        onConfirm={async () => {
          if (!discarding) return;
          // A failure is reported on the row, which stays.
          await discard(discarding.id);
          setDiscarding(null);
        }}
      />
    </>
  );
}

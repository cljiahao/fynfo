'use client';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAmountVisibility } from '@/features/privacy';
import { APPLE_PAY_SETUP_HREF, PAGE_ROUTES } from '@/lib/constants/routes';
import { formatAmount, formatSGD } from '@/lib/utils/currency';
import { format } from 'date-fns/format';
import { parseISO } from 'date-fns/parseISO';
import { ChevronDown, ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { EXPENSE_TYPE_LABELS } from '../constants';
import { useCaptureInbox } from '../hooks/use-capture-inbox';
import type { CaptureFiledEntry, CaptureHeldEntry } from '../lib/capture-inbox';

const REASON_LABEL: Record<CaptureHeldEntry['reason'], string> = {
  'possible-duplicate': 'Possible duplicate',
  'needs-amount': 'Foreign currency: enter the SGD amount',
  unreadable: 'Could not be read',
};

function foreignAmount(currency: string, amountCents: number): string {
  const figure = formatAmount(amountCents / 100);
  // XXX is the ISO 4217 code for no currency, which means nothing on screen.
  return currency === 'XXX'
    ? `${figure} foreign currency`
    : `${currency} ${figure}`;
}

interface HeldRowProps {
  entry: CaptureHeldEntry;
  busy: boolean;
  failed: boolean;
  onAdd: (sgdAmount?: string) => void;
  onDiscard: () => void;
}

function HeldRow({ entry, busy, failed, onAdd, onDiscard }: HeldRowProps) {
  const { mask } = useAmountVisibility();
  const [sgdAmount, setSgdAmount] = useState('');
  const { tap, reason } = entry;
  const foreign = tap !== undefined && tap.currency !== 'SGD';
  const name = tap?.merchant ?? 'Unknown tap';

  const submit = (event: FormEvent) => {
    event.preventDefault();
    onAdd(foreign ? sgdAmount.trim() : undefined);
  };

  return (
    <li className="flex flex-wrap items-center justify-between gap-2 py-2">
      <div className="min-w-0 text-sm">
        <p className="font-medium break-words">{name}</p>
        <p className="text-muted-foreground">
          {tap &&
            `${mask(
              foreign
                ? foreignAmount(tap.currency, tap.amountCents)
                : formatSGD(tap.amountCents / 100)
            )} · ${format(parseISO(tap.at.slice(0, 10)), 'd MMM')} · `}
          {REASON_LABEL[reason]}
        </p>
        {failed && (
          <p role="alert" className="text-destructive">
            {foreign ? 'Check the amount and try again.' : 'Try again.'}
          </p>
        )}
      </div>
      <form onSubmit={submit} className="flex items-center gap-2">
        {foreign && (
          <Input
            aria-label={`SGD amount for ${name}`}
            inputMode="decimal"
            placeholder="SGD"
            value={sgdAmount}
            onChange={(event) => setSgdAmount(event.target.value)}
            className="h-8 w-24"
            required
          />
        )}
        {tap && (
          <Button type="submit" size="sm" disabled={busy}>
            Add
          </Button>
        )}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={busy}
          onClick={onDiscard}
        >
          Discard
        </Button>
      </form>
    </li>
  );
}

interface SavedTapsProps {
  label: string;
  entries: CaptureFiledEntry[];
  busy: ReadonlySet<string>;
  errorId: string | null;
  onRemove: (id: string) => void;
}

function SavedTaps({
  label,
  entries,
  busy,
  errorId,
  onRemove,
}: SavedTapsProps) {
  const { mask } = useAmountVisibility();
  const [open, setOpen] = useState(false);
  const Chevron = open ? ChevronDown : ChevronRight;

  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="text-muted-foreground flex w-full items-center gap-1 py-2 text-left text-sm"
      >
        {label}
        <Chevron aria-hidden className="size-4" />
      </button>
      {open && (
        <>
          <ul className="max-h-60 divide-y overflow-y-auto">
            {entries.map((entry) => (
              <li
                key={entry.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2"
              >
                <div className="min-w-0 text-sm">
                  <p className="font-medium break-words">{entry.merchant}</p>
                  <p className="text-muted-foreground">
                    {`${mask(formatSGD(entry.amountCents / 100))} · ${format(
                      parseISO(entry.date.slice(0, 10)),
                      'd MMM'
                    )} · ${EXPENSE_TYPE_LABELS[entry.category]}`}
                  </p>
                  {errorId === entry.id && (
                    <p role="alert" className="text-destructive">
                      Try again.
                    </p>
                  )}
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={`Remove ${entry.merchant}`}
                  disabled={busy.has(entry.id)}
                  onClick={() => onRemove(entry.id)}
                >
                  Remove
                </Button>
              </li>
            ))}
          </ul>
          <Link
            href={PAGE_ROUTES.SPENDING}
            className="inline-block py-2 text-sm underline"
          >
            View in Spending
          </Link>
        </>
      )}
    </div>
  );
}

/** Files pending taps quietly: a count of what was saved, and what needs the owner. */
export function CaptureInbox() {
  const { held, filed, wasReset, busy, errorId, add, discard, remove } =
    useCaptureInbox();
  const savedLabel =
    filed.length === 0
      ? ''
      : `${filed.length} ${filed.length === 1 ? 'tap' : 'taps'} saved`;
  return (
    <>
      {/* Always mounted: a live region added together with its text is often not read. */}
      <p role="status" className="sr-only">
        {savedLabel}
      </p>
      {(held.length > 0 || filed.length > 0 || wasReset) && (
        <div className="mx-auto w-full px-4 pt-4 sm:px-6">
          <section
            aria-label="Captured taps"
            className="bg-card divide-y rounded-xl border px-4 py-2"
          >
            {wasReset && (
              <p role="alert" className="py-2 text-sm">
                Background capture was reset for your safety. Create a new key
                in{' '}
                <Link href={APPLE_PAY_SETUP_HREF} className="underline">
                  Apple Pay setup
                </Link>{' '}
                and paste it into your Shortcut.
              </p>
            )}
            {held.length > 0 && (
              <ul className="max-h-60 divide-y overflow-y-auto">
                {held.map((entry) => (
                  <HeldRow
                    key={entry.id}
                    entry={entry}
                    busy={busy.has(entry.id)}
                    failed={errorId === entry.id}
                    onAdd={(sgdAmount) => void add(entry.id, sgdAmount)}
                    onDiscard={() => void discard(entry.id)}
                  />
                ))}
              </ul>
            )}
            {filed.length > 0 && (
              <SavedTaps
                label={savedLabel}
                entries={filed}
                busy={busy}
                errorId={errorId}
                onRemove={(id) => void remove(id)}
              />
            )}
          </section>
        </div>
      )}
    </>
  );
}

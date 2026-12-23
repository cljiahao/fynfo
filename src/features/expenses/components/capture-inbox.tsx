'use client';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAmountVisibility } from '@/features/privacy';
import { PAGE_ROUTES } from '@/lib/constants/routes';
import { formatSGD } from '@/lib/utils/currency';
import { format } from 'date-fns/format';
import { parseISO } from 'date-fns/parseISO';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { useCaptureInbox } from '../hooks/use-capture-inbox';
import type { CaptureHeldEntry } from '../lib/capture-inbox';

const REASON_LABEL: Record<CaptureHeldEntry['reason'], string> = {
  'possible-duplicate': 'Possible duplicate',
  'needs-amount': 'Foreign currency: enter the SGD amount',
  unreadable: 'Could not be read',
};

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
                ? `${tap.currency} ${(tap.amountCents / 100).toFixed(2)}`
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

/** Files pending taps quietly; renders only when something needs the owner. */
export function CaptureInbox() {
  const { held, wasReset, busy, errorId, add, discard } = useCaptureInbox();
  if (held.length === 0 && !wasReset) return null;
  return (
    <div className="mx-auto w-full px-4 pt-4 sm:px-6">
      <section
        aria-label="Taps to review"
        className="bg-card rounded-xl border px-4 py-2"
      >
        {wasReset && (
          <p role="alert" className="py-2 text-sm">
            Background capture was reset for your safety. Create a new key in{' '}
            <Link href={PAGE_ROUTES.SETTINGS} className="underline">
              Settings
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
                busy={busy === entry.id}
                failed={errorId === entry.id}
                onAdd={(sgdAmount) => void add(entry.id, sgdAmount)}
                onDiscard={() => void discard(entry.id)}
              />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

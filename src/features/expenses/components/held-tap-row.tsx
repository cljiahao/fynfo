'use client';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAmountVisibility } from '@/features/privacy';
import { formatAmount, formatSGD } from '@/lib/utils/currency';
import { format } from 'date-fns/format';
import { parseISO } from 'date-fns/parseISO';
import { useState, type FormEvent } from 'react';
import type { CaptureHeldEntry } from '../lib/capture-inbox';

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

export const heldTapName = ({ tap }: CaptureHeldEntry) =>
  tap?.merchant ?? 'Unknown tap';

export function heldTapAmount({ tap }: CaptureHeldEntry): string | undefined {
  if (!tap) return undefined;
  return tap.currency === 'SGD'
    ? formatSGD(tap.amountCents / 100)
    : foreignAmount(tap.currency, tap.amountCents);
}

interface HeldTapRowProps {
  entry: CaptureHeldEntry;
  busy: boolean;
  failed: boolean;
  onAdd: (sgdAmount?: string) => void;
  onDiscard: () => void;
}

export function HeldTapRow({
  entry,
  busy,
  failed,
  onAdd,
  onDiscard,
}: HeldTapRowProps) {
  const { mask } = useAmountVisibility();
  const [sgdAmount, setSgdAmount] = useState('');
  const { tap, reason } = entry;
  const foreign = tap !== undefined && tap.currency !== 'SGD';
  const name = heldTapName(entry);
  const amount = heldTapAmount(entry);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    onAdd(foreign ? sgdAmount.trim() : undefined);
  };

  return (
    <li className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
      <div className="min-w-0 text-sm">
        <p className="font-medium break-words">{name}</p>
        <p className="text-muted-foreground">
          {tap &&
            amount &&
            `${mask(amount)} · ${format(parseISO(tap.at.slice(0, 10)), 'd MMM')} · `}
          {REASON_LABEL[reason]}
        </p>
        {failed && (
          <p role="alert" className="text-destructive">
            {foreign ? 'Check the amount and try again.' : 'Try again.'}
          </p>
        )}
      </div>
      <form onSubmit={submit} className="ml-auto flex items-center gap-2">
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

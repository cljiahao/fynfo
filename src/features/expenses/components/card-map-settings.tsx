'use client';

import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useState } from 'react';
import { useCardMap, useSaveCardMap } from '../hooks/use-card-map';
import {
  CARD_MAP_BANKS,
  CARD_MAP_BANK_LABELS,
  CARD_MAP_MAX_ENTRIES,
  cardMapSchema,
  type CardMapBank,
  type CardMapEntry,
} from '../lib/card-map';

const EMPTY_ENTRY: CardMapEntry = {
  walletCard: '',
  bank: 'dbs',
  cardLabel: '',
};

export function CardMapSettings() {
  const { data, isLoading, isError } = useCardMap();
  const save = useSaveCardMap();
  const [draft, setDraft] = useState<CardMapEntry[] | null>(null);
  const [error, setError] = useState('');
  const entries = draft ?? data ?? [];

  function update(index: number, patch: Partial<CardMapEntry>) {
    setError('');
    setDraft(
      entries.map((entry, i) => (i === index ? { ...entry, ...patch } : entry))
    );
  }

  function submit() {
    const parsed = cardMapSchema.safeParse(entries);
    if (!parsed.success) {
      setError(
        'Give every card a Wallet name and a label. Wallet names must be unique.'
      );
      return;
    }
    setError('');
    save.mutate(parsed.data, { onSuccess: () => setDraft(null) });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Wallet cards</CardTitle>
        <CardDescription>
          Map each Apple Pay card to the card it appears as on your statement,
          so captured payments can be matched when you import.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {isLoading ? (
          <p className="text-muted-foreground text-sm">Loading cards...</p>
        ) : isError ? (
          <p role="alert" className="text-destructive text-sm">
            Could not load your card map. Unlock your vault and reload.
          </p>
        ) : (
          <>
            {entries.map((entry, index) => (
              <div
                key={index}
                className="grid gap-2 sm:grid-cols-[1fr_9rem_1fr_auto]"
              >
                <Input
                  aria-label={`Wallet card name ${index + 1}`}
                  placeholder="Wallet card name"
                  maxLength={200}
                  value={entry.walletCard}
                  onChange={(event) =>
                    update(index, { walletCard: event.target.value })
                  }
                />
                <Select
                  value={entry.bank}
                  onValueChange={(bank) =>
                    update(index, { bank: bank as CardMapBank })
                  }
                >
                  <SelectTrigger
                    aria-label={`Bank ${index + 1}`}
                    className="w-full"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CARD_MAP_BANKS.map((bank) => (
                      <SelectItem key={bank} value={bank}>
                        {CARD_MAP_BANK_LABELS[bank]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Input
                  aria-label={`Statement card label ${index + 1}`}
                  placeholder="Statement card label"
                  maxLength={200}
                  value={entry.cardLabel}
                  onChange={(event) =>
                    update(index, { cardLabel: event.target.value })
                  }
                />
                <Button
                  type="button"
                  variant="outline"
                  aria-label={`Remove card ${index + 1}`}
                  onClick={() => {
                    setError('');
                    setDraft(entries.filter((_, i) => i !== index));
                  }}
                >
                  Remove
                </Button>
              </div>
            ))}
            {error && (
              <p role="alert" className="text-destructive text-sm">
                {error}
              </p>
            )}
            {save.isError && (
              <p role="alert" className="text-destructive text-sm">
                Could not save your cards. Try again.
              </p>
            )}
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={entries.length >= CARD_MAP_MAX_ENTRIES}
                onClick={() => setDraft([...entries, EMPTY_ENTRY])}
              >
                Add card
              </Button>
              <Button
                type="button"
                disabled={draft === null || save.isPending}
                onClick={submit}
              >
                {save.isPending ? 'Saving...' : 'Save cards'}
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

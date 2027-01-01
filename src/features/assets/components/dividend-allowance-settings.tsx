'use client';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAmountVisibility } from '@/features/privacy';
import { useState } from 'react';
import {
  DEFAULT_DIVIDEND_SPEND_SHARE_PCT,
  DEFAULT_DIVIDEND_SPEND_THRESHOLD_PCT,
} from '../constants';
import { useSaveDividendAllowance } from '../hooks/use-dividend-allowance';
import { usePlannerSettings } from '../hooks/use-planner-settings';
import type { PlannerSettingsData } from '../types';

const FIELDS = [
  {
    key: 'spendThresholdPct',
    id: 'dividend-allowance-threshold',
    label: 'Dividend allowance starts at coverage',
  },
  {
    key: 'spendSharePct',
    id: 'dividend-allowance-share',
    label: 'Share of dividends above it',
  },
] as const;

type Draft = Record<(typeof FIELDS)[number]['key'], string>;

function draftOf(settings: PlannerSettingsData | null): Draft {
  return {
    spendThresholdPct: String(
      settings?.dividendSpendThresholdPct ??
        DEFAULT_DIVIDEND_SPEND_THRESHOLD_PCT
    ),
    spendSharePct: String(
      settings?.dividendSpendSharePct ?? DEFAULT_DIVIDEND_SPEND_SHARE_PCT
    ),
  };
}

const clampPct = (value: string) =>
  Math.min(100, Math.max(0, Number(value) || 0));

export function DividendAllowanceSettings() {
  const { data: settings } = usePlannerSettings();

  return (
    <details>
      <summary className="flex min-h-10 cursor-pointer items-center text-sm font-medium">
        Dividend allowance
      </summary>
      {/* Values shown before the stored ones arrive could be saved over them. */}
      {settings !== undefined && <AllowanceForm saved={draftOf(settings)} />}
    </details>
  );
}

function AllowanceForm({ saved }: { saved: Draft }) {
  const { canReveal, hidden } = useAmountVisibility();
  const { mutate, isPending, isError } = useSaveDividendAllowance();
  // Null until the user types, so a refetch never overwrites an edit.
  const [draft, setDraft] = useState<Draft | null>(null);
  // Once the store holds the edit, follow the store again.
  if (
    draft !== null &&
    FIELDS.every((field) => draft[field.key] === saved[field.key])
  ) {
    setDraft(null);
  }
  const shown = draft ?? saved;
  const locked = hidden || !canReveal();
  const blocked = locked || isPending;

  function submit() {
    if (blocked) return;
    // An emptied field keeps its saved figure; only a typed 0 means zero.
    const pct = (key: keyof Draft) =>
      clampPct(shown[key].trim() === '' ? saved[key] : shown[key]);
    const input = {
      spendThresholdPct: pct('spendThresholdPct'),
      spendSharePct: pct('spendSharePct'),
    };
    // The fields show exactly what is sent.
    setDraft({
      spendThresholdPct: String(input.spendThresholdPct),
      spendSharePct: String(input.spendSharePct),
    });
    mutate(input);
  }

  return (
    <form
      className="space-y-3 pt-1"
      // Out-of-range figures are clamped on save rather than blocked.
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        {FIELDS.map((field) => (
          <div key={field.key} className="space-y-1">
            <Label htmlFor={field.id}>{field.label}</Label>
            <div className="flex items-center gap-1.5">
              <Input
                id={field.id}
                type="number"
                inputMode="decimal"
                min="0"
                max="100"
                className="h-10"
                // Blanked, not cleared: the draft returns with the amounts.
                value={locked ? '' : shown[field.key]}
                disabled={locked}
                onChange={(event) =>
                  setDraft({ ...shown, [field.key]: event.target.value })
                }
              />
              <span className="text-muted-foreground text-sm">%</span>
            </div>
          </div>
        ))}
      </div>
      {locked && (
        <p className="text-muted-foreground text-xs">
          Reveal amounts to edit your dividend allowance.
        </p>
      )}
      {isError && (
        <div role="alert" className="flex items-center gap-2">
          <p className="text-destructive text-xs">Could not save</p>
          <Button
            type="button"
            variant="outline"
            className="h-10"
            disabled={blocked}
            onClick={submit}
          >
            Retry
          </Button>
        </div>
      )}
      <Button type="submit" className="h-10" disabled={blocked}>
        {isPending ? 'Saving' : 'Save dividend allowance'}
      </Button>
    </form>
  );
}

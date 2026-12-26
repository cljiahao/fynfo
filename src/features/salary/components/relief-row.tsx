'use client';

import { useAmountVisibility } from '@/features/privacy';

import { NumericInput } from '@/components/numeric-input';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { formatSGD } from '@/lib/utils/currency';
import { Info } from 'lucide-react';
import { useId, useState } from 'react';
import { RELIEF_CATALOG } from '../constants';
import type { ReliefState } from '../lib/tax-reliefs';

type ReliefDef = (typeof RELIEF_CATALOG)[number];

// A row with a picker is wider than a phone, so there the picker drops under
// the label.
const PICKER_ROW = 'flex flex-wrap items-center gap-x-3 gap-y-2 sm:flex-nowrap';
const PICKER_SLOT =
  'order-last basis-full pl-7 sm:order-none sm:basis-auto sm:pl-0';

// Label + info tooltip, shared by the dialog's auto-computed rows and ReliefRow.
export function ReliefLabel({
  label,
  description,
}: {
  label: string;
  description: string;
}) {
  return (
    <span className="inline-flex items-center gap-1.5">
      {label}
      <Tooltip>
        <TooltipTrigger asChild>
          <Info className="text-muted-foreground size-3.5 shrink-0 cursor-help" />
        </TooltipTrigger>
        <TooltipContent side="top" className="max-w-64 text-xs">
          {description}
        </TooltipContent>
      </Tooltip>
    </span>
  );
}

interface ReliefRowProps {
  def: ReliefDef;
  state: ReliefState | undefined;
  onUpdate: (update: Partial<ReliefState>) => void;
}

// The relief state map is owned by the dialog.
export function ReliefRow({ def, state: rawState, onUpdate }: ReliefRowProps) {
  const { hidden, mask, canReveal } = useAmountVisibility();
  const checkboxId = useId();
  // Remembers what was typed so "0" (stored 0) is not collapsed to an empty
  // field mid-edit, while an emptied field still stores 0.
  const [draft, setDraft] = useState<number | null>(null);
  const state = rawState ?? {
    enabled: false,
    amount: def.defaultAmount,
    count: 1,
    variant: def.variants?.[0]?.value ?? '',
  };

  if (def.maxCount) {
    return (
      <div className={PICKER_ROW}>
        <Checkbox
          id={checkboxId}
          disabled={hidden}
          checked={state.enabled}
          onCheckedChange={(v) => {
            if (!canReveal()) return;
            const enabled = v === true;
            const count = enabled ? Math.max(state.count, 1) : state.count;
            onUpdate({
              enabled,
              count,
              amount: enabled ? def.defaultAmount * count : 0,
            });
          }}
        />
        <Label
          htmlFor={checkboxId}
          className="min-w-0 flex-1 cursor-pointer text-sm"
        >
          <ReliefLabel label={def.label} description={def.description} />
        </Label>
        <div className={PICKER_SLOT}>
          <Select
            value={hidden ? '' : String(state.count)}
            disabled={hidden || !state.enabled}
            onValueChange={(v) => {
              if (!canReveal()) return;
              const count = Number(v);
              onUpdate({ count, amount: def.defaultAmount * count });
            }}
          >
            <SelectTrigger
              aria-label={`${def.label} count`}
              className="h-8 w-20 text-sm"
            >
              <SelectValue placeholder={hidden ? 'Hidden' : undefined} />
            </SelectTrigger>
            <SelectContent>
              {Array.from({ length: def.maxCount }, (_, i) => (
                <SelectItem key={i + 1} value={String(i + 1)}>
                  {i + 1}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <span className="text-muted-foreground w-24 text-right text-sm tabular-nums">
          {mask(state.enabled ? formatSGD(state.amount) : '—')}
        </span>
      </div>
    );
  }

  if (def.variants) {
    return (
      <div className={PICKER_ROW}>
        <Checkbox
          id={checkboxId}
          disabled={hidden}
          checked={state.enabled}
          onCheckedChange={(v) => {
            if (!canReveal()) return;
            const enabled = v === true;
            const variant = state.variant || def.variants![0].value;
            const matched = def.variants!.find((vr) => vr.value === variant);
            onUpdate({
              enabled,
              variant,
              amount: enabled ? (matched?.amount ?? def.defaultAmount) : 0,
            });
          }}
        />
        <Label
          htmlFor={checkboxId}
          className="min-w-0 flex-1 cursor-pointer text-sm"
        >
          <ReliefLabel label={def.label} description={def.description} />
        </Label>
        <div className={PICKER_SLOT}>
          <Select
            value={hidden ? '' : state.variant}
            disabled={hidden || !state.enabled}
            onValueChange={(v) => {
              if (!canReveal()) return;
              const matched = def.variants!.find((vr) => vr.value === v);
              onUpdate({
                variant: v,
                amount: matched?.amount ?? def.defaultAmount,
              });
            }}
          >
            <SelectTrigger
              aria-label={`${def.label} option`}
              className="h-8 w-40 text-sm"
            >
              <SelectValue placeholder={hidden ? 'Hidden' : undefined} />
            </SelectTrigger>
            <SelectContent>
              {def.variants.map((v) => (
                <SelectItem key={v.value} value={v.value}>
                  {v.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <span className="text-muted-foreground w-24 text-right text-sm tabular-nums">
          {mask(state.enabled ? formatSGD(state.amount) : '—')}
        </span>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-3">
      <Checkbox
        id={checkboxId}
        disabled={hidden}
        checked={state.enabled}
        onCheckedChange={(v) => {
          if (canReveal()) onUpdate({ enabled: v === true });
        }}
      />
      <div className="flex flex-1 items-center gap-2">
        <Label
          htmlFor={checkboxId}
          className="min-w-0 flex-1 cursor-pointer text-sm"
        >
          <ReliefLabel label={def.label} description={def.description} />
        </Label>
        <NumericInput
          aria-label={`${def.label} amount (SGD)`}
          currency="SGD"
          className="h-8 w-24 text-sm"
          disabled={hidden || !state.enabled}
          value={
            hidden
              ? null
              : (draft ?? 0) === state.amount
                ? draft
                : state.amount || null
          }
          onValueChange={(next) => {
            if (!canReveal()) return;
            setDraft(next);
            onUpdate({ amount: next ?? 0 });
          }}
        />
      </div>
    </div>
  );
}

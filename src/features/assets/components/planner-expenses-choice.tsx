'use client';

import { useAmountVisibility } from '@/features/privacy';
import { formatSGD } from '@/lib/utils/currency';
import { useId, useState } from 'react';

import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

import { EXPENSE_TREND_STEADY_PCT } from '../constants';
import type { ExpensesBasis } from './planner-lines';

/** A number is the user's own monthly figure. */
export type ExpensesChoice = 'avg12' | 'avg3' | number;

export interface PlannerExpensesChoiceProps {
  avg12: number;
  avg3: number;
  /** The stored own figure; null unless that is what was picked. */
  ownAmount: number | null;
  chosen: ExpensesBasis;
  /** What the plan uses; differs when the 3-month average cannot be trusted. */
  effective: ExpensesBasis;
  onChange: (choice: ExpensesChoice) => void;
}

export function PlannerExpensesChoice({
  avg12,
  avg3,
  ownAmount,
  chosen,
  effective,
  onChange,
}: PlannerExpensesChoiceProps) {
  const { hidden, canReveal, mask } = useAmountVisibility();
  const id = useId();
  // Non-null while the own figure is being typed, which keeps its radio picked
  // even when the field is momentarily empty.
  const [draft, setDraft] = useState<string | null>(null);
  const picked: ExpensesBasis = draft !== null ? 'own' : chosen;
  const planned =
    effective === 'own'
      ? (ownAmount ?? 0)
      : effective === 'avg3'
        ? avg3
        : avg12;
  const checkImports =
    effective === 'avg3' &&
    avg12 > 0 &&
    ((avg12 - avg3) / avg12) * 100 >= EXPENSE_TREND_STEADY_PCT - 1e-9;

  const pick = (choice: ExpensesChoice) => {
    if (!canReveal()) return;
    setDraft(null);
    onChange(choice);
  };

  const options: {
    basis: ExpensesBasis;
    label: string;
    choice: ExpensesChoice;
  }[] = [
    {
      basis: 'avg12',
      label: `12-month average ${mask(formatSGD(avg12))}`,
      choice: 'avg12',
    },
    {
      basis: 'avg3',
      label: `3-month average ${mask(formatSGD(avg3))}`,
      choice: 'avg3',
    },
    { basis: 'own', label: 'My own figure', choice: Math.round(planned) },
  ];

  return (
    <div className="space-y-2">
      <fieldset>
        <legend className="text-xs font-medium">Plan on</legend>
        {options.map((option) => (
          <label
            key={option.basis}
            className="flex min-h-10 items-center gap-2 text-sm"
          >
            <input
              type="radio"
              name={id}
              className="accent-primary size-4 shrink-0"
              disabled={hidden}
              checked={picked === option.basis}
              onChange={() => pick(option.choice)}
            />
            <span>{option.label}</span>
          </label>
        ))}
      </fieldset>
      {picked === 'own' && (
        <div className="space-y-1">
          <Label htmlFor={`${id}-own`} className="text-xs">
            Monthly expenses
          </Label>
          <Input
            id={`${id}-own`}
            type="number"
            min="0"
            className="h-10"
            disabled={hidden}
            value={hidden ? '' : (draft ?? ownAmount ?? '')}
            onChange={(e) => {
              if (!canReveal()) return;
              const raw = e.target.value;
              setDraft(raw);
              if (raw !== '') onChange(Math.max(0, Number(raw) || 0));
            }}
            onBlur={() => {
              setDraft(null);
              if (draft === '' && canReveal()) onChange('avg12');
            }}
          />
        </div>
      )}
      {checkImports && (
        <p className="text-muted-foreground text-xs">
          Check recent expenses are all imported.
        </p>
      )}
    </div>
  );
}

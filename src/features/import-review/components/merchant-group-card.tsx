'use client';

import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { EXPENSE_TYPE_LABELS, type ExpenseType } from '@/features/expenses';
import { useAmountVisibility } from '@/features/privacy';
import { formatAmount } from '@/lib/utils/currency';
import { ChevronDown } from 'lucide-react';
import type { ReactNode } from 'react';
import { IMPORT_REVIEW_COPY } from '../constants';
import type { MerchantGroup } from '../types';

interface MerchantGroupCardProps {
  group: MerchantGroup;
  controlId: string;
  open: boolean;
  disabled: boolean;
  onToggle: () => void;
  onDecide: (category: ExpenseType) => void;
  /** The group's line cards, shown while it is open. */
  children: ReactNode;
}

export function MerchantGroupCard({
  group,
  controlId,
  open,
  disabled,
  onToggle,
  onDecide,
  children,
}: MerchantGroupCardProps) {
  const { hidden, mask } = useAmountVisibility();
  const name = hidden ? mask(group.merchant) : group.merchant;
  const suggested = group.suggestedCategory;
  return (
    <div
      role="group"
      aria-label={name}
      className="space-y-2 border-b px-3 py-3"
    >
      <div className="flex items-baseline justify-between gap-3">
        <p className="min-w-0 font-medium break-words">{name}</p>
        <p className="text-sm whitespace-nowrap tabular-nums">
          SGD {mask(formatAmount(group.totalCents / 100))}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Select
          value=""
          disabled={disabled}
          onValueChange={(value) => onDecide(value as ExpenseType)}
        >
          <SelectTrigger
            id={`${controlId}-category`}
            className="min-h-11 min-w-44 flex-1"
            aria-label={`Category for ${name}`}
          >
            <SelectValue placeholder={IMPORT_REVIEW_COPY.chooseCategory} />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(EXPENSE_TYPE_LABELS).map(([key, label]) => (
              <SelectItem key={key} value={key}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {suggested && (
          <Button
            type="button"
            variant="secondary"
            className="min-h-11"
            disabled={disabled}
            onClick={() => onDecide(suggested)}
          >
            Use {EXPENSE_TYPE_LABELS[suggested]}
          </Button>
        )}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="min-h-11"
          aria-expanded={open}
          onClick={onToggle}
        >
          {IMPORT_REVIEW_COPY.lineCount(group.count)}
          <ChevronDown
            aria-hidden="true"
            className={open ? 'rotate-180' : undefined}
          />
        </Button>
      </div>
      {open && <div className="border-l-2 pl-1">{children}</div>}
    </div>
  );
}

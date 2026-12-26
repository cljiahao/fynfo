'use client';

import { useAmountVisibility } from '@/features/privacy';
import { localToday } from '@/lib/dates';

import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Input } from '@/components/ui/input';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { TableCell, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { format } from 'date-fns/format';
import { CalendarIcon, Copy, Trash2, Users, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  EXPENSE_KIND_EFFECT_COPY,
  EXPENSE_KIND_LABELS,
  EXPENSE_KINDS,
  EXPENSE_TYPE_LABELS,
} from '../constants';
import { sameExpenseValues } from '../lib/reuse-draft';
import { getSplitAllocationError } from '../lib/split-amounts';
import {
  generateId,
  isSpendingRecord,
  resolveSplitConfirm,
} from '../lib/utils';
import { expenseDataSchema } from '../schemas';
import type { ExpenseData, ExpenseKind, ExpenseSplitData } from '../types';
import { ExpenseTypeSelect } from './expense-type-select';
import { SplitDialog } from './split-dialog';

interface EditableRowProps {
  row: ExpenseData;
  isNew: boolean;
  peopleSuggestions: string[];
  onSave: (data: ExpenseData) => void | Promise<void>;
  onDelete: (id: string) => void;
  onCancel?: () => void;
  onReuse?: (expense: ExpenseData, origin: HTMLButtonElement) => void;
}

// One inline-editable expense row. Owns its local draft + save/blur/split
// state machine; commits via onSave/onDelete callbacks from the table.
export function EditableRow({
  row,
  isNew,
  peopleSuggestions,
  onSave,
  onDelete,
  onCancel,
  onReuse,
}: EditableRowProps) {
  const { hidden, mask, canReveal, getHideEpoch } = useAmountVisibility();
  const [data, setData] = useState<ExpenseData>(row);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const lifetime = useRef({ active: true });
  const [splitDialogOpen, setSplitDialogOpenState] = useState(false);
  const splitDialogOpenRef = useRef(false);
  const setSplitDialogOpen = (open: boolean) => {
    splitDialogOpenRef.current = open;
    setSplitDialogOpenState(open);
  };
  const [dateOpen, setDateOpenState] = useState(false);
  const dateOpenRef = useRef(false);
  const setDateOpen = (open: boolean) => {
    dateOpenRef.current = open;
    setDateOpenState(open);
  };
  const typeOpenRef = useRef(false);
  // Separate from typeOpenRef: the category list is still open when its input
  // blurs, and leaving the row from there has to save.
  const kindOpenRef = useRef(false);
  const [splitSelectOpen, setSplitSelectOpenState] = useState(false);
  const splitSelectOpenRef = useRef(false);
  const setSplitSelectOpen = (open: boolean) => {
    splitSelectOpenRef.current = open;
    setSplitSelectOpenState(open);
  };
  const skipNextBlurRef = useRef(false);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const instance = { active: true };
    lifetime.current = instance;
    return () => {
      instance.active = false;
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, []);

  const update = (patch: Partial<ExpenseData>) => {
    if (!canReveal() || savingRef.current) return;
    setData((prev) => ({ ...prev, ...patch }));
  };

  const handleRowKeyDown = (e: React.KeyboardEvent) => {
    if (!canReveal() || savingRef.current) {
      if (e.key === 'Enter' || e.key === 'Escape') e.preventDefault();
      return;
    }
    if (
      e.key === 'Enter' &&
      !dateOpenRef.current &&
      !typeOpenRef.current &&
      !kindOpenRef.current &&
      !splitSelectOpenRef.current &&
      !splitDialogOpenRef.current
    ) {
      e.preventDefault();
      handleSave();
    } else if (e.key === 'Escape' && isNew && onCancel) {
      e.preventDefault();
      onCancel();
    }
  };

  const handleKindChange = (kind: ExpenseKind) => {
    if (!canReveal() || savingRef.current) return;
    // Household split maths never sees non-expense kinds, so they stay self.
    update(
      kind === 'expense'
        ? { kind: undefined }
        : { kind, splitType: 'self', splits: [] }
    );
  };

  const handleSplitTypeChange = (splitType: 'self' | 'shared') => {
    if (!canReveal() || savingRef.current) return;
    if (splitType === 'self') {
      update({ splitType, splits: [] });
    } else {
      update({ splitType });
      setSplitDialogOpen(true);
    }
  };

  const handleSplitConfirm = (splits: ExpenseSplitData[]) => {
    if (!canReveal() || savingRef.current) return;
    const { next, shouldSave } = resolveSplitConfirm(data, isNew, splits);
    setData(next);
    if (shouldSave) onSave(next);
  };

  const saveDraft = async (draft: ExpenseData) => {
    if (!canReveal() || savingRef.current) return;
    const instance = lifetime.current;
    const error =
      draft.splitType === 'shared'
        ? getSplitAllocationError(draft.amount, draft.splits)
        : null;
    if (error) {
      toast.error(error);
      return;
    }
    if (isNew || onReuse) {
      savingRef.current = true;
      setSaving(true);
      setDateOpen(false);
      setSplitSelectOpen(false);
      setSplitDialogOpen(false);
    }
    try {
      await onSave({ ...draft, id: draft.id || generateId() });
    } catch {
      return;
    } finally {
      if ((isNew || onReuse) && instance.active) {
        savingRef.current = false;
        setSaving(false);
      }
    }
  };

  const handleSave = () => {
    if (!canReveal() || savingRef.current) return;
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    if (!data.date || data.amount <= 0) {
      toast.error('Date and amount are required');
      return;
    }
    saveDraft(data);
  };

  const handleRowBlur = (e: React.FocusEvent<HTMLTableRowElement>) => {
    if (
      e.relatedTarget instanceof Element &&
      e.relatedTarget.closest('[data-amount-visibility-toggle]')
    )
      return;
    if (!canReveal() || savingRef.current) return;
    if (e.currentTarget.contains(e.relatedTarget as Node)) return;
    if (skipNextBlurRef.current) {
      skipNextBlurRef.current = false;
      return;
    }
    if (
      dateOpenRef.current ||
      kindOpenRef.current ||
      splitDialogOpenRef.current ||
      splitSelectOpenRef.current
    ) {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      return;
    }
    if (!data.date || data.amount <= 0) {
      if (isNew && onCancel) onCancel();
      return;
    }
    const snapshot = { ...data };
    const draftEpoch = getHideEpoch();
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null;
      if (getHideEpoch() === draftEpoch) saveDraft(snapshot);
    }, 400);
  };

  const splitSummary =
    data.splits.length > 0 ? data.splits.map((s) => s.person).join(', ') : null;

  return (
    <>
      <TableRow
        className={cn(
          'hover:bg-muted/40 border-b transition-colors max-md:grid max-md:grid-cols-2 max-md:gap-2 max-md:rounded-lg max-md:border max-md:p-3',
          isNew && 'bg-accent/30',
          !isSpendingRecord(data) && 'opacity-80'
        )}
        aria-busy={saving || undefined}
        onKeyDown={handleRowKeyDown}
        onBlur={handleRowBlur}
      >
        <TableCell className="px-2 py-2 max-md:p-0">
          <Popover
            open={dateOpen && !saving && !hidden}
            onOpenChange={(open) => {
              if (canReveal() && !savingRef.current) setDateOpen(open);
            }}
          >
            <PopoverTrigger asChild>
              <Button
                variant="outline"
                disabled={hidden || saving}
                className={cn(
                  'h-9 w-full justify-start gap-2 text-xs font-normal',
                  !data.date && 'text-muted-foreground'
                )}
              >
                <CalendarIcon className="size-3.5" />
                {data.date
                  ? format(new Date(data.date), 'dd MMM yyyy')
                  : 'Pick date'}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0" align="start">
              <Calendar
                mode="single"
                defaultMonth={data.date ? new Date(data.date) : undefined}
                selected={data.date ? new Date(data.date) : undefined}
                onSelect={(date) => {
                  if (date) {
                    update({ date: format(date, 'yyyy-MM-dd') });
                    setDateOpen(false);
                  }
                }}
                initialFocus
              />
              <div className="border-border border-t p-2">
                <Button
                  variant="ghost"
                  size="sm"
                  className="w-full"
                  disabled={hidden || saving}
                  onClick={() => {
                    update({ date: localToday() });
                    setDateOpen(false);
                  }}
                >
                  Today
                </Button>
              </div>
            </PopoverContent>
          </Popover>
        </TableCell>
        <TableCell className="px-2 py-2 max-md:p-0">
          <ExpenseTypeSelect
            value={data.type}
            disabled={hidden || saving}
            onChange={(t) => update({ type: t })}
            onSubmit={handleSave}
            onOpenChange={(open) => {
              typeOpenRef.current = open;
            }}
            className="w-full"
            inputClassName="text-xs"
          />
        </TableCell>
        <TableCell className="px-2 py-2 max-md:p-0">
          <Select
            value={data.kind ?? 'expense'}
            onValueChange={(v) => handleKindChange(v as ExpenseKind)}
            onOpenChange={(open) => {
              kindOpenRef.current = open;
            }}
          >
            <SelectTrigger
              aria-label="Kind"
              title={EXPENSE_KIND_EFFECT_COPY[data.kind ?? 'expense']}
              disabled={hidden || saving}
              className="h-9 w-full px-2 text-xs"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent onKeyDown={(event) => event.stopPropagation()}>
              {EXPENSE_KINDS.map((kind) => (
                <SelectItem key={kind} value={kind}>
                  {EXPENSE_KIND_LABELS[kind]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {data.capture && (
            <span className="bg-accent text-accent-foreground mt-1 inline-block rounded-full px-2 py-0.5 text-[11px] font-medium">
              Captured
            </span>
          )}
          {data.kind && (
            <p className="text-muted-foreground mt-1 text-[11px] leading-tight">
              {data.kind === 'refund'
                ? `Refund: subtracts from ${EXPENSE_TYPE_LABELS[data.type] ?? data.type}`
                : 'Not counted as spending'}
            </p>
          )}
        </TableCell>
        <TableCell className="px-2 py-2 max-md:col-span-2 max-md:p-0">
          <Input
            value={hidden ? '' : data.item}
            disabled={hidden || saving}
            onChange={(e) => update({ item: e.target.value })}
            aria-label="Edit item / brand"
            placeholder="Brand"
            className="h-9 w-full text-xs"
          />
        </TableCell>
        <TableCell className="px-2 py-2 max-md:col-span-2 max-md:p-0">
          <Input
            value={hidden ? '' : data.info}
            disabled={hidden || saving}
            onChange={(e) => update({ info: e.target.value })}
            aria-label="Edit description"
            placeholder="Description"
            className="h-9 w-full text-xs"
          />
        </TableCell>
        <TableCell className="px-2 py-2 max-md:p-0">
          <Input
            type="number"
            aria-label="Amount (SGD)"
            step="0.01"
            min="0"
            value={hidden ? '' : data.amount || ''}
            disabled={hidden || saving}
            onChange={(e) => update({ amount: Number(e.target.value) || 0 })}
            placeholder="0.00"
            className="h-9 w-full text-right text-xs tabular-nums"
          />
        </TableCell>
        <TableCell className="px-2 py-2 max-md:col-span-2 max-md:p-0">
          <div className="flex items-center gap-2 max-md:flex-wrap max-md:justify-end md:justify-center">
            <Select
              open={splitSelectOpen && !saving && !hidden}
              value={data.splitType}
              onValueChange={(v) =>
                handleSplitTypeChange(v as 'self' | 'shared')
              }
              onOpenChange={(open) => {
                if (canReveal() && !savingRef.current) setSplitSelectOpen(open);
              }}
            >
              <SelectTrigger
                aria-label="Split"
                disabled={hidden || saving}
                className="h-9 w-[86px] shrink-0 px-2 text-xs max-md:mr-auto"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent onKeyDown={(event) => event.stopPropagation()}>
                <SelectItem value="self">Self</SelectItem>
                <SelectItem value="shared" disabled={Boolean(data.kind)}>
                  Shared
                </SelectItem>
              </SelectContent>
            </Select>
            <div className="flex items-center justify-center max-md:contents md:w-9 md:shrink-0">
              {data.splitType === 'shared' && (
                <Button
                  type="button"
                  variant="outline"
                  className="hover:bg-accent h-9 min-w-0 gap-1 bg-transparent px-2 text-xs font-normal shadow-none max-md:order-last max-md:w-full max-md:justify-start md:w-full md:px-1 dark:bg-transparent"
                  disabled={hidden || saving}
                  title={mask(splitSummary || 'Add people')}
                  aria-label={mask(splitSummary || 'Add...')}
                  onClick={() => {
                    if (canReveal() && !savingRef.current)
                      setSplitDialogOpen(true);
                  }}
                >
                  <Users className="text-muted-foreground size-3.5 shrink-0" />
                  <span className="max-md:hidden">
                    {data.splits.length || '+'}
                  </span>
                  <span className="truncate md:hidden">
                    {mask(splitSummary || 'Add...')}
                  </span>
                </Button>
              )}
              {!isNew && onReuse && data.splitType === 'self' && (
                <Button
                  variant="outline"
                  size="icon"
                  className="size-9 shrink-0 md:w-full"
                  title="Reuse"
                  aria-label="Reuse"
                  disabled={
                    hidden ||
                    saving ||
                    !sameExpenseValues(data, row) ||
                    !expenseDataSchema.safeParse(row).success
                  }
                  onKeyDown={(event) => event.stopPropagation()}
                  onClick={(event) => {
                    if (
                      !canReveal() ||
                      savingRef.current ||
                      !sameExpenseValues(data, row)
                    )
                      return;
                    if (saveTimerRef.current) {
                      clearTimeout(saveTimerRef.current);
                      saveTimerRef.current = null;
                    }
                    skipNextBlurRef.current = true;
                    onReuse(row, event.currentTarget);
                  }}
                >
                  <Copy className="size-3.5" />
                </Button>
              )}
              {(isNew ||
                data.kind ||
                (!onReuse && data.splitType === 'self')) && (
                <span aria-hidden className="max-md:hidden" />
              )}
            </div>
            {isNew && onCancel ? (
              <Button
                variant="outline"
                size="icon"
                className="size-9 shrink-0"
                disabled={hidden || saving}
                onClick={onCancel}
                title={saving ? 'Saving expense' : 'Cancel'}
                aria-label={saving ? 'Saving expense' : 'Cancel edit'}
              >
                {saving ? (
                  <>
                    <Spinner className="size-3.5" />
                    <span className="sr-only">Saving…</span>
                  </>
                ) : (
                  <X className="size-3.5" />
                )}
              </Button>
            ) : (
              <Button
                variant="outline"
                size="icon"
                className="text-destructive hover:bg-destructive/10 hover:text-destructive size-9 shrink-0"
                onMouseDown={() => {
                  skipNextBlurRef.current = true;
                  if (saveTimerRef.current) {
                    clearTimeout(saveTimerRef.current);
                    saveTimerRef.current = null;
                  }
                }}
                disabled={hidden}
                onClick={() => {
                  if (canReveal()) onDelete(data.id);
                }}
                title="Delete"
                aria-label="Delete expense"
              >
                <Trash2 className="size-3.5" />
              </Button>
            )}
          </div>
        </TableCell>
      </TableRow>

      <SplitDialog
        open={splitDialogOpen && !saving}
        onOpenChange={(open) => {
          if (canReveal() && !savingRef.current) setSplitDialogOpen(open);
        }}
        totalAmount={data.amount}
        initialSplits={data.splits}
        peopleSuggestions={peopleSuggestions}
        onConfirm={handleSplitConfirm}
      />
    </>
  );
}

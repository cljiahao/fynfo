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
import { ConfirmDeleteDialog, RowActions } from '@/components/widgets';
import { cn } from '@/lib/utils';
import { formatSGD } from '@/lib/utils/currency';
import { format } from 'date-fns/format';
import { CalendarIcon, Copy, Users, X } from 'lucide-react';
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

// Half strength, so a page of always-open boxes reads as a table.
const FAINT_BORDER = 'border-input/50 dark:border-input/50';

// A shadow, so the marker takes no layout space. The row is its left edge as a
// card below `md`; from there up the first cell is.
const CAPTURED_ROW_LINE = 'max-md:shadow-[inset_3px_0_0_var(--brand)]';
const CAPTURED_CELL_LINE = 'md:shadow-[inset_3px_0_0_var(--brand)]';

// The row saves on Enter, which would otherwise swallow a button's own press.
function keepKeyOnButton(event: React.KeyboardEvent) {
  if (event.key === 'Enter') event.stopPropagation();
}

interface EditableRowProps {
  row: ExpenseData;
  isNew: boolean;
  peopleSuggestions: string[];
  /** Resolve `false` when nothing was stored, so leaving the row tries again. */
  onSave: (data: ExpenseData) => unknown;
  onDelete: (id: string) => void;
  onCancel?: () => void;
  onReuse?: (expense: ExpenseData, origin: HTMLButtonElement) => void;
  domId?: string;
  highlighted?: boolean;
  /** False once the expense has gone, so a late save cannot bring it back. */
  stillSaved?: (id: string) => boolean;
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
  domId,
  highlighted,
  stillSaved,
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
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  // Read by the blur that the opening dialog causes, before a re-render.
  const confirmingDeleteRef = useRef(false);
  const setDeleteConfirm = (open: boolean) => {
    confirmingDeleteRef.current = open;
    setConfirmingDelete(open);
  };
  const deleteRef = useRef<HTMLDivElement>(null);
  // Text of the amount box while it has focus, so typing is never reformatted.
  const [amountText, setAmountText] = useState<string | null>(null);
  const shownAmount = amountText ?? (data.amount ? data.amount.toFixed(2) : '');
  // What was last stored or handed over to be stored. Leaving a row that still
  // matches it writes nothing.
  const submittedRef = useRef<ExpenseData | null>(row);
  // Closing the split dialog puts focus back in the row. Leaving a blank new row
  // straight after that must not discard it.
  const backFromSplitRef = useRef(false);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // What the waiting timer will run.
  const pendingSaveRef = useRef<() => void>(() => {});
  useEffect(() => {
    const instance = { active: true };
    lifetime.current = instance;
    return () => {
      instance.active = false;
      // Paging or filtering can take the row away before its save has run.
      // The save itself refuses once amounts are hidden or the vault locked.
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
        pendingSaveRef.current();
      }
    };
  }, []);

  const cancel = () => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = null;
    onCancel?.();
  };

  const update = (patch: Partial<ExpenseData>) => {
    if (!canReveal() || savingRef.current) return;
    backFromSplitRef.current = false;
    setData((prev) => ({ ...prev, ...patch }));
  };

  const submit = async (draft: ExpenseData) => {
    submittedRef.current = draft;
    let stored = false;
    try {
      stored = (await onSave(draft)) !== false;
    } finally {
      // A later submission outranks this one's failure.
      if (!stored && submittedRef.current === draft)
        submittedRef.current = null;
    }
  };

  const isSubmitted = (draft: ExpenseData) =>
    submittedRef.current !== null &&
    sameExpenseValues(draft, submittedRef.current);

  const handleRowKeyDown = (e: React.KeyboardEvent) => {
    // The row itself is focused after a jump to it; keys there edit nothing.
    if (e.target === e.currentTarget) return;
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
      cancel();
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
    // The caller reports a failed save; `submit` only has to forget it.
    if (shouldSave) void submit(next).catch(() => {});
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
      await submit({ ...draft, id: draft.id || generateId() });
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
      toast.error(data.date ? 'Enter an amount above 0' : 'Choose a date');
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
    if (e.currentTarget.contains(e.relatedTarget as Node)) {
      backFromSplitRef.current = false;
      return;
    }
    if (skipNextBlurRef.current) {
      skipNextBlurRef.current = false;
      return;
    }
    if (
      dateOpenRef.current ||
      kindOpenRef.current ||
      splitDialogOpenRef.current ||
      splitSelectOpenRef.current ||
      confirmingDeleteRef.current
    ) {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      return;
    }
    if (!data.date || data.amount <= 0) {
      if (isNew && onCancel && !backFromSplitRef.current) cancel();
      backFromSplitRef.current = false;
      return;
    }
    if (isSubmitted(data)) {
      // An edit that was put back must not leave its own save waiting.
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
      return;
    }
    const snapshot = { ...data };
    const draftEpoch = getHideEpoch();
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    pendingSaveRef.current = () => {
      saveTimerRef.current = null;
      if (getHideEpoch() !== draftEpoch || isSubmitted(snapshot)) return;
      if (!isNew && stillSaved?.(snapshot.id) === false) return;
      saveDraft(snapshot);
    };
    saveTimerRef.current = setTimeout(() => pendingSaveRef.current(), 400);
  };

  const deleteName = hidden
    ? 'This expense'
    : `"${data.item.trim() || (EXPENSE_TYPE_LABELS[data.type] ?? data.type)}" (${formatSGD(data.amount)})`;
  const deleteDescription = `${deleteName} will be deleted.${
    data.splits.length > 0 || row.splits.length > 0
      ? ' Its split goes too.'
      : ''
  }`;

  const splitSummary =
    data.splits.length > 0 ? data.splits.map((s) => s.person).join(', ') : null;

  return (
    <>
      <TableRow
        id={domId}
        data-highlighted={highlighted || undefined}
        className={cn(
          'max-md:grid max-md:grid-cols-2 max-md:gap-2 max-md:rounded-lg max-md:border max-md:p-3',
          data.capture && CAPTURED_ROW_LINE,
          isNew && 'bg-accent/30',
          !isSpendingRecord(data) && 'opacity-80',
          highlighted &&
            'bg-accent outline-ring outline-2 -outline-offset-2 motion-reduce:transition-none'
        )}
        aria-busy={saving || undefined}
        onKeyDown={handleRowKeyDown}
        onBlur={handleRowBlur}
        onPointerDown={() => {
          backFromSplitRef.current = false;
        }}
      >
        <TableCell
          className={cn('max-md:p-0', data.capture && CAPTURED_CELL_LINE)}
          title={data.capture ? 'Captured from Apple Pay' : undefined}
        >
          {data.capture && (
            <span className="sr-only">Captured from Apple Pay</span>
          )}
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
                  FAINT_BORDER,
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
        <TableCell className="max-md:p-0">
          <ExpenseTypeSelect
            value={data.type}
            disabled={hidden || saving}
            onChange={(t) => update({ type: t })}
            onSubmit={handleSave}
            onOpenChange={(open) => {
              typeOpenRef.current = open;
            }}
            className="w-full"
            inputClassName={cn('text-xs', FAINT_BORDER)}
          />
        </TableCell>
        <TableCell className="max-md:p-0">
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
              className={cn('h-9 w-full px-2 text-xs', FAINT_BORDER)}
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
          {data.kind && (
            <p className="text-muted-foreground mt-1 text-[11px] leading-tight">
              {data.kind === 'refund'
                ? `Refund: subtracts from ${EXPENSE_TYPE_LABELS[data.type] ?? data.type}`
                : 'Not counted as spending'}
            </p>
          )}
        </TableCell>
        <TableCell className="max-md:col-span-2 max-md:p-0">
          <Input
            value={hidden ? '' : data.item}
            disabled={hidden || saving}
            onChange={(e) => update({ item: e.target.value })}
            aria-label="Edit item / brand"
            placeholder="Brand"
            className={cn('h-9 w-full min-w-0 text-xs', FAINT_BORDER)}
          />
        </TableCell>
        <TableCell className="max-md:col-span-2 max-md:p-0">
          <Input
            value={hidden ? '' : data.info}
            disabled={hidden || saving}
            onChange={(e) => update({ info: e.target.value })}
            aria-label="Edit description"
            placeholder="Description"
            className={cn('h-9 w-full text-xs', FAINT_BORDER)}
          />
        </TableCell>
        <TableCell className="max-md:p-0">
          <Input
            type="number"
            aria-label="Amount (SGD)"
            step="0.01"
            min="0"
            value={hidden ? '' : shownAmount}
            disabled={hidden || saving}
            onFocus={() => setAmountText(shownAmount)}
            onBlur={() => setAmountText(null)}
            onChange={(e) => {
              setAmountText(e.target.value);
              update({ amount: Number(e.target.value) || 0 });
            }}
            placeholder="0.00"
            className={cn(
              'h-9 w-full text-right text-xs tabular-nums',
              FAINT_BORDER
            )}
          />
        </TableCell>
        <TableCell className="max-md:col-span-2 max-md:p-0">
          <div className="flex items-center gap-2 max-md:flex-wrap max-md:justify-end">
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
                className={cn(
                  'h-9 w-[86px] shrink-0 px-2 text-xs max-md:mr-auto',
                  FAINT_BORDER
                )}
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
                  className={cn(
                    'hover:bg-accent h-9 min-w-0 gap-1 bg-transparent px-2 text-xs font-normal shadow-none max-md:order-last max-md:w-full max-md:justify-start md:w-full md:px-1 dark:bg-transparent',
                    FAINT_BORDER
                  )}
                  disabled={hidden || saving}
                  onKeyDown={keepKeyOnButton}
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
                  className={cn('size-9 shrink-0 md:w-full', FAINT_BORDER)}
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
                className={cn('size-9 shrink-0', FAINT_BORDER)}
                disabled={hidden || saving}
                onClick={cancel}
                onKeyDown={keepKeyOnButton}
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
              // Runs before the row's blur, which would otherwise save the row
              // being deleted.
              <div
                ref={deleteRef}
                data-slot="delete-action"
                className="shrink-0"
                onKeyDown={keepKeyOnButton}
                onMouseDown={() => {
                  skipNextBlurRef.current = true;
                  if (saveTimerRef.current) {
                    clearTimeout(saveTimerRef.current);
                    saveTimerRef.current = null;
                  }
                }}
              >
                <RowActions
                  remove={{
                    label: 'Delete expense',
                    disabled: hidden,
                    onClick: () => {
                      if (!canReveal()) return;
                      // Not every browser focuses a clicked button, and the
                      // dialog returns focus to whatever had it.
                      deleteRef.current?.querySelector('button')?.focus();
                      setDeleteConfirm(true);
                    },
                  }}
                />
              </div>
            )}
          </div>
        </TableCell>
      </TableRow>

      <SplitDialog
        open={splitDialogOpen && !saving}
        onOpenChange={(open) => {
          if (!canReveal() || savingRef.current) return;
          if (!open) backFromSplitRef.current = true;
          setSplitDialogOpen(open);
        }}
        totalAmount={data.amount}
        initialSplits={data.splits}
        peopleSuggestions={peopleSuggestions}
        onConfirm={handleSplitConfirm}
      />

      <ConfirmDeleteDialog
        open={confirmingDelete}
        onOpenChange={setDeleteConfirm}
        title="Delete expense?"
        description={deleteDescription}
        isPending={false}
        disabled={hidden}
        onConfirm={() => {
          if (!canReveal()) return;
          if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
          saveTimerRef.current = null;
          onDelete(data.id);
          setDeleteConfirm(false);
        }}
      />
    </>
  );
}

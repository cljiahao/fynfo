'use client';

import { AmountsHiddenNotice, useAmountVisibility } from '@/features/privacy';
import { toCents } from '@/lib/money';

import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { RowActions, TableFrame } from '@/components/widgets';
import { formatSGD } from '@/lib/utils/currency';
import { Plus } from 'lucide-react';
import { useRef, useState } from 'react';
import {
  allocateEvenSplits,
  getSplitAllocationError,
} from '../lib/split-amounts';
import type { ExpenseSplitData } from '../types';

interface SplitDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  totalAmount: number;
  initialSplits: ExpenseSplitData[];
  peopleSuggestions: string[];
  onConfirm: (splits: ExpenseSplitData[]) => void;
}

export function SplitDialog({
  open,
  onOpenChange,
  totalAmount,
  initialSplits,
  peopleSuggestions,
  onConfirm,
}: SplitDialogProps) {
  const { hidden, mask, canReveal } = useAmountVisibility();
  const [splits, setSplits] = useState<ExpenseSplitData[]>(initialSplits);
  const [newName, setNewName] = useState('');
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [paidFor, setPaidFor] = useState(false);
  // There is no DialogTrigger, so the dialog cannot return focus by itself.
  const openerRef = useRef<Element | null>(null);

  // Reset reused drafts on opening without an effect-triggered extra render.
  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setSplits(initialSplits);
      setNewName('');
      setShowSuggestions(false);
      setPaidFor(false);
    }
  }

  const existingNames = splits.map((s) => s.person);
  const filtered = peopleSuggestions.filter(
    (s) =>
      s.toLowerCase().includes(newName.toLowerCase()) &&
      !existingNames.includes(s)
  );

  const totalPeople = paidFor ? splits.length : splits.length + 1;

  const computeEvenSplitsFor = (
    list: ExpenseSplitData[],
    isPaidFor: boolean
  ) => {
    return allocateEvenSplits(totalAmount, list, isPaidFor);
  };

  const computeEvenSplits = (list: ExpenseSplitData[]) =>
    computeEvenSplitsFor(list, paidFor);

  const addPerson = (name: string) => {
    if (!canReveal()) return;
    const trimmed = name.trim();
    if (!trimmed || existingNames.includes(trimmed)) return;

    const newSplits = [
      ...splits,
      { person: trimmed, amount: 0, settled: false },
    ];
    setSplits(computeEvenSplits(newSplits));
    setNewName('');
    setShowSuggestions(false);
  };

  const removePerson = (name: string) => {
    if (!canReveal()) return;
    const newSplits = splits.filter((s) => s.person !== name);
    if (newSplits.length === 0) {
      setSplits([]);
      return;
    }
    setSplits(computeEvenSplits(newSplits));
  };

  const updateSplitAmount = (person: string, amount: number) => {
    if (!canReveal()) return;
    setSplits((prev) =>
      prev.map((s) => (s.person === person ? { ...s, amount } : s))
    );
  };

  const toggleSettled = (person: string) => {
    if (!canReveal()) return;
    setSplits((prev) =>
      prev.map((s) => (s.person === person ? { ...s, settled: !s.settled } : s))
    );
  };

  const resetToEven = () => {
    if (!canReveal()) return;
    setSplits((prev) => computeEvenSplits(prev));
  };

  const othersCents = splits.reduce((sum, s) => sum + toCents(s.amount), 0);
  const othersTotal = othersCents / 100;
  const yourShare = (toCents(totalAmount) - othersCents) / 100;
  const allocationError = getSplitAllocationError(totalAmount, splits);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="top-8 max-h-[calc(100vh-4rem)] translate-y-0 grid-cols-1 overflow-y-auto sm:max-w-md"
        onOpenAutoFocus={() => {
          openerRef.current = document.activeElement;
        }}
        onCloseAutoFocus={(event) => {
          const opener = openerRef.current;
          if (opener instanceof HTMLElement && opener.isConnected) {
            event.preventDefault();
            opener.focus();
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>Split Expense</DialogTitle>
          <DialogDescription>
            Total: {mask(formatSGD(totalAmount))}
          </DialogDescription>
        </DialogHeader>
        <AmountsHiddenNotice />

        <div className="space-y-4">
          <div className="grid grid-cols-2 rounded-lg border p-1 text-xs font-medium">
            <Button
              type="button"
              variant={!paidFor ? 'default' : 'ghost'}
              disabled={hidden}
              onClick={() => {
                if (!canReveal()) return;
                setPaidFor(false);
                setSplits((prev) => computeEvenSplitsFor(prev, false));
              }}
              className={`h-auto rounded-md px-3 py-1.5 text-xs font-medium shadow-none ${!paidFor ? '' : 'hover:text-foreground hover:bg-transparent'}`}
            >
              Splitting with
            </Button>
            <Button
              type="button"
              variant={paidFor ? 'default' : 'ghost'}
              disabled={hidden}
              onClick={() => {
                if (!canReveal()) return;
                setPaidFor(true);
                setSplits((prev) => computeEvenSplitsFor(prev, true));
              }}
              className={`h-auto rounded-md px-3 py-1.5 text-xs font-medium shadow-none ${paidFor ? '' : 'hover:text-foreground hover:bg-transparent'}`}
            >
              Paid for
            </Button>
          </div>
          <p className="text-muted-foreground -mt-2 text-xs">
            {paidFor
              ? 'Divide the full bill among the others. Custom shares may leave a remainder for you.'
              : "You're in on the bill — the cost is divided between you and the others."}
          </p>

          <div className="relative">
            <div className="flex gap-2">
              <Input
                value={hidden ? '' : newName}
                disabled={hidden}
                onChange={(e) => {
                  setNewName(e.target.value);
                  setShowSuggestions(true);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && newName.trim()) {
                    e.preventDefault();
                    addPerson(newName);
                  }
                }}
                onFocus={() => setShowSuggestions(true)}
                onBlur={() => setTimeout(() => setShowSuggestions(false), 200)}
                placeholder="Add person's name..."
                aria-label="Add person's name"
                className="h-9 text-sm"
              />
              <Button
                size="sm"
                variant="outline"
                onClick={() => addPerson(newName)}
                disabled={hidden || !newName.trim()}
                aria-label="Add person"
              >
                <Plus className="size-4" />
              </Button>
            </div>
            {!hidden &&
              showSuggestions &&
              filtered.length > 0 &&
              newName.length > 0 && (
                <div className="bg-popover absolute top-full z-10 mt-1 w-full rounded-md border py-1 shadow-md">
                  {filtered.map((s) => (
                    <Button
                      key={s}
                      type="button"
                      variant="ghost"
                      disabled={hidden}
                      className="text-foreground hover:bg-muted h-auto w-full justify-start rounded-none px-3 py-1.5 text-left font-normal"
                      onMouseDown={() => addPerson(s)}
                    >
                      {s}
                    </Button>
                  ))}
                </div>
              )}
          </div>

          {splits.length > 0 && (
            <>
              <TableFrame>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Person</TableHead>
                      <TableHead className="w-[120px] text-right">
                        Owes
                      </TableHead>
                      <TableHead className="w-[60px] text-center">
                        Settled
                      </TableHead>
                      <TableHead className="w-14">
                        <span className="sr-only">Actions</span>
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {splits.map((s) => (
                      <TableRow key={s.person}>
                        <TableCell className="font-medium wrap-anywhere">
                          {mask(s.person)}
                        </TableCell>
                        <TableCell>
                          <Input
                            type="number"
                            step="0.01"
                            min="0"
                            aria-label={`Amount owed by ${mask(s.person)}`}
                            aria-invalid={Boolean(allocationError)}
                            value={hidden ? '' : s.amount || ''}
                            disabled={hidden}
                            onChange={(e) =>
                              updateSplitAmount(
                                s.person,
                                Number(e.target.value) || 0
                              )
                            }
                            className="h-7 w-full text-right text-xs tabular-nums"
                          />
                        </TableCell>
                        <TableCell className="text-center">
                          <Checkbox
                            disabled={hidden}
                            checked={s.settled}
                            aria-label={`Settled by ${mask(s.person)}`}
                            onCheckedChange={() => toggleSettled(s.person)}
                          />
                        </TableCell>
                        <TableCell>
                          <RowActions
                            remove={{
                              label: `Remove ${mask(s.person)}`,
                              disabled: hidden,
                              onClick: () => removePerson(s.person),
                            }}
                          />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableFrame>

              <div className="flex items-center justify-between">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={hidden}
                  onClick={resetToEven}
                  className="text-xs"
                >
                  Split evenly
                </Button>
                <span className="text-muted-foreground text-xs">
                  {totalPeople} {totalPeople === 1 ? 'person' : 'people'}; equal
                  splits distribute remainder cents
                </span>
              </div>

              <Separator />

              <div className="space-y-1 text-sm">
                <div className="flex-between">
                  <span className="text-muted-foreground">They owe you</span>
                  <span className="font-medium">
                    {mask(formatSGD(othersTotal))}
                  </span>
                </div>
                <div className="flex-between">
                  <span className="font-medium">Your share</span>
                  <span className="font-semibold">
                    {mask(allocationError ? '—' : formatSGD(yourShare))}
                  </span>
                </div>
              </div>
            </>
          )}

          {splits.length === 0 && (
            <p className="text-muted-foreground py-4 text-center text-sm">
              Add people above to split this expense with.
            </p>
          )}

          {allocationError && (
            <p role="alert" className="text-destructive text-sm">
              {allocationError}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              disabled={hidden || Boolean(allocationError)}
              onClick={() => {
                if (!canReveal() || allocationError) return;
                onConfirm(splits);
                onOpenChange(false);
              }}
            >
              Confirm
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

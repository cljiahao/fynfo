'use client';

import { AmountsHiddenNotice, useAmountVisibility } from '@/features/privacy';

import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { Spinner } from '@/components/ui/spinner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { formatSGD } from '@/lib/utils/currency';
import { useId, useRef, useState } from 'react';
import { toast } from 'sonner';
import { RELIEF_CATALOG } from '../constants';
import { useTaxReliefs, useUpsertTaxReliefs } from '../hooks/use-tax-reliefs';
import { computeAutoReliefs } from '../lib/tax-cpf';
import {
  buildInitialState,
  buildReliefItems,
  computeTotal,
  type ReliefState,
  type ReliefStateMap,
} from '../lib/tax-reliefs';
import type { TaxReliefData } from '../types';
import { ReliefLabel, ReliefRow } from './relief-row';
import type { ReliefItem } from './salary-summary';

interface TaxReliefsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  earnedIncomeRelief: number;
  isNsman: boolean;
  onSaveNsman: (isNsman: boolean) => Promise<unknown>;
  isNonResident: boolean;
  onConfirm?: (items: ReliefItem[]) => void;
}

function enabledReliefs(state: ReliefStateMap): TaxReliefData[] {
  return RELIEF_CATALOG.flatMap(({ key }) => {
    const relief = state.get(key);
    return relief?.enabled ? [{ reliefKey: key, amount: relief.amount }] : [];
  });
}

// A successful write outranks the saved value it replaced until the refetch
// moves that value on, so a retry sends only what is still unsaved.
interface Written<T> {
  over: T;
  value: T;
}

function latestSaved<T>(saved: T, written: Written<T> | null): T {
  return written?.over === saved ? written.value : saved;
}

type ReliefsFormProps = Pick<
  TaxReliefsDialogProps,
  | 'earnedIncomeRelief'
  | 'isNsman'
  | 'onSaveNsman'
  | 'onConfirm'
  | 'onOpenChange'
> & {
  initialState: ReliefStateMap;
  year: number;
  saving: boolean;
  onSavingChange: (saving: boolean) => void;
};

// Lives inside the dialog content, so closing discards everything entered.
function ReliefsForm({
  earnedIncomeRelief,
  isNsman,
  onSaveNsman,
  onConfirm,
  onOpenChange,
  initialState,
  year,
  saving,
  onSavingChange,
}: ReliefsFormProps) {
  const { hidden, mask, canReveal } = useAmountVisibility();
  const upsertReliefs = useUpsertTaxReliefs(year);
  // Only what the owner has touched; everything else follows the saved values.
  const [edits, setEdits] = useState<ReliefStateMap>(() => new Map());
  const [nsmanDraft, setNsmanDraft] = useState<boolean | null>(null);
  const reliefState: ReliefStateMap = new Map([...initialState, ...edits]);
  const nsman = nsmanDraft ?? isNsman;
  const nsmanId = useId();
  const writtenReliefs = useRef<Written<string>>(null);
  const writtenNsman = useRef<Written<boolean>>(null);

  const updateRelief = (key: string, update: Partial<ReliefState>) => {
    if (!canReveal()) return;
    setEdits((prev) => {
      const current = prev.get(key) ?? initialState.get(key);
      return current ? new Map(prev).set(key, { ...current, ...update }) : prev;
    });
  };

  const handleConfirm = async () => {
    if (!canReveal()) {
      toast.info('Show amounts before saving tax reliefs');
      return;
    }
    const writes: Promise<void>[] = [];

    const savedReliefs = JSON.stringify(enabledReliefs(initialState));
    const reliefs = enabledReliefs(reliefState);
    const snapshot = JSON.stringify(reliefs);
    if (
      edits.size > 0 &&
      snapshot !== latestSaved(savedReliefs, writtenReliefs.current)
    ) {
      writes.push(
        upsertReliefs.mutateAsync(reliefs).then(() => {
          writtenReliefs.current = { over: savedReliefs, value: snapshot };
        })
      );
    }
    if (
      nsmanDraft !== null &&
      nsmanDraft !== latestSaved(isNsman, writtenNsman.current)
    ) {
      writes.push(
        onSaveNsman(nsmanDraft).then(() => {
          writtenNsman.current = { over: isNsman, value: nsmanDraft };
        })
      );
    }

    onSavingChange(true);
    const results = await Promise.allSettled(writes);
    onSavingChange(false);
    if (results.some((result) => result.status === 'rejected')) {
      toast.error('Could not save your tax reliefs');
      return;
    }
    onConfirm?.(buildReliefItems(reliefState));
    onOpenChange(false);
  };

  const additionalTotal = computeTotal(reliefState);
  const nsmanRelief = computeAutoReliefs(
    { birthYear: null, isNsman: nsman, residencyStatus: 'resident' },
    year
  ).nsmanRelief;
  const grandTotal = earnedIncomeRelief + nsmanRelief + additionalTotal;

  return (
    <TooltipProvider delayDuration={200}>
      <div className="space-y-4">
        {/* Auto-computed reliefs */}
        <div>
          <p className="text-muted-foreground mb-2 text-xs font-semibold tracking-wide">
            Auto-computed (from profile)
          </p>
          <div className="space-y-2">
            <div className="flex-between text-sm">
              <ReliefLabel
                label="Earned Income Relief"
                description="Based on your age from profile. Below 55: SGD 1,000 / 55–59: SGD 6,000 / 60+: SGD 8,000."
              />
              <span className="font-medium">
                {mask(formatSGD(earnedIncomeRelief))}
              </span>
            </div>
          </div>
        </div>

        <Separator />

        {/* Additional reliefs */}
        <div>
          <p className="text-muted-foreground mb-3 text-xs font-semibold tracking-wide">
            Additional reliefs
          </p>
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <Checkbox
                id={nsmanId}
                disabled={hidden || saving}
                checked={nsman}
                onCheckedChange={(v) => {
                  if (canReveal()) setNsmanDraft(v === true);
                }}
              />
              <Label
                htmlFor={nsmanId}
                className="min-w-0 flex-1 cursor-pointer text-sm"
              >
                <ReliefLabel
                  label="NSMan Relief"
                  description="SGD 1,500 for male SC/PR who completed compulsory NS."
                />
              </Label>
              <span className="text-muted-foreground w-24 text-right text-sm tabular-nums">
                {mask(nsman ? formatSGD(nsmanRelief) : '—')}
              </span>
            </div>
            {RELIEF_CATALOG.map((def) => (
              <ReliefRow
                key={def.key}
                def={def}
                state={reliefState.get(def.key)}
                onUpdate={(update) => updateRelief(def.key, update)}
              />
            ))}
          </div>
        </div>

        <Separator />

        {/* Total */}
        <div className="flex-between text-sm font-semibold">
          <span>Total Tax Reliefs</span>
          <span>{mask(formatSGD(grandTotal))}</span>
        </div>
        <p className="text-muted-foreground text-xs">
          The SGD 80,000 personal relief cap includes CPF. These requested
          reliefs exclude CPF; the estimate applies the combined cap.
        </p>

        {/* Confirm */}
        <div className="flex justify-end">
          <Button onClick={handleConfirm} disabled={hidden || saving}>
            {saving && <Spinner size="sm" className="mr-2" />}
            Confirm
          </Button>
        </div>
      </div>
    </TooltipProvider>
  );
}

function TaxReliefsDialogInner({
  open,
  onOpenChange,
  isNonResident,
  year,
  ...form
}: TaxReliefsDialogProps & { initialState: ReliefStateMap; year: number }) {
  const [saving, setSaving] = useState(false);

  return (
    <Dialog
      open={open}
      // Dismissing mid-save would let that save close a later session.
      onOpenChange={(next) => {
        if (!saving) onOpenChange(next);
      }}
    >
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Tax Reliefs ({year})</DialogTitle>
          <DialogDescription>
            {isNonResident
              ? 'Non-residents are not eligible for personal tax reliefs.'
              : 'Select your applicable reliefs and confirm to update your tax calculation.'}
          </DialogDescription>
        </DialogHeader>

        <AmountsHiddenNotice />
        {isNonResident ? (
          <p className="text-muted-foreground py-4 text-center text-sm">
            Non-resident employment uses the higher of 15% or resident rates,
            without personal reliefs.
          </p>
        ) : (
          <ReliefsForm
            {...form}
            onOpenChange={onOpenChange}
            year={year}
            saving={saving}
            onSavingChange={setSaving}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

export function TaxReliefsDialog(props: TaxReliefsDialogProps) {
  const currentYear = new Date().getFullYear();
  const {
    data: savedReliefs,
    isLoading,
    isError,
    refetch,
  } = useTaxReliefs(currentYear);

  if (isLoading) return null;

  if (isError) {
    return (
      <Dialog open={props.open} onOpenChange={props.onOpenChange}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Couldn&apos;t load your tax reliefs</DialogTitle>
            <DialogDescription>Retry before making changes.</DialogDescription>
          </DialogHeader>
          <Button onClick={() => void refetch()}>Retry</Button>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <TaxReliefsDialogInner
      {...props}
      initialState={buildInitialState(savedReliefs ?? null)}
      year={currentYear}
    />
  );
}

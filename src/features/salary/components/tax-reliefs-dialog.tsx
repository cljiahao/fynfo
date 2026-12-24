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
import { useEffect, useId, useRef, useState } from 'react';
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

function TaxReliefsDialogInner({
  open,
  onOpenChange,
  earnedIncomeRelief,
  isNsman,
  onSaveNsman,
  isNonResident,
  onConfirm,
  initialState,
  year,
}: TaxReliefsDialogProps & { initialState: ReliefStateMap; year: number }) {
  const { hidden, mask, canReveal } = useAmountVisibility();
  const upsertReliefs = useUpsertTaxReliefs(year);
  const [reliefState, setReliefState] = useState(initialState);
  const [nsman, setNsman] = useState(isNsman);
  const [saving, setSaving] = useState(false);
  const nsmanId = useId();
  // What the database holds. It advances per successful write, so a retry after
  // one of the two saves failed sends only what is still unsaved.
  const writtenRef = useRef({
    reliefs: JSON.stringify(enabledReliefs(initialState)),
    nsman: isNsman,
  });

  // Notify parent of initial items on mount
  const notifiedRef = useRef<boolean | null>(null);
  if (notifiedRef.current == null) {
    notifiedRef.current = true;
    queueMicrotask(() => onConfirm?.(buildReliefItems(initialState)));
  }

  // Stable mutate ref
  const mutateRef = useRef(upsertReliefs.mutateAsync);
  useEffect(() => {
    mutateRef.current = upsertReliefs.mutateAsync;
  });

  const updateRelief = (key: string, update: Partial<ReliefState>) => {
    if (!canReveal()) return;
    setReliefState((prev) => {
      const next = new Map(prev);
      const current = next.get(key) ?? {
        enabled: false,
        amount: 0,
        count: 1,
        variant: '',
      };
      next.set(key, { ...current, ...update });
      return next;
    });
  };

  const handleConfirm = async () => {
    if (!canReveal()) {
      toast.info('Show amounts before saving tax reliefs');
      return;
    }
    const written = writtenRef.current;
    const reliefs = enabledReliefs(reliefState);
    const snapshot = JSON.stringify(reliefs);
    const writes: Promise<void>[] = [];
    if (snapshot !== written.reliefs) {
      writes.push(
        mutateRef.current(reliefs).then(() => {
          written.reliefs = snapshot;
        })
      );
    }
    if (nsman !== written.nsman) {
      writes.push(
        onSaveNsman(nsman).then(() => {
          written.nsman = nsman;
        })
      );
    }
    setSaving(true);
    const results = await Promise.allSettled(writes);
    setSaving(false);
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
    <Dialog open={open} onOpenChange={onOpenChange}>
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
                        if (canReveal()) setNsman(v === true);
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

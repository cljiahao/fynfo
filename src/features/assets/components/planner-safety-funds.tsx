'use client';

import { ProgressBar } from '@/components/widgets/progress-bar';
import { useAmountVisibility } from '@/features/privacy';
import { formatSGD } from '@/lib/utils/currency';

import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

import { safetyFundsPosition, type SafetyFund } from '../lib/safety-funds';

const FUND_NAMES: Record<SafetyFund, string> = {
  savings: 'emergency fund',
  bonds: 'war chest',
};

export interface PlannerSafetyFundsProps {
  /** Balance of the emergency fund. */
  savings: number;
  /** Balance of the war chest. */
  bonds: number;
  emergencyTarget: number;
  warChestTarget: number;
  emergencyMonths: number;
  warChestMonths: number;
  onChange: (patch: {
    emergencyMonths?: number;
    warChestMonths?: number;
  }) => void;
  /** "Mon YYYY" of the snapshot the balances come from; null without one. */
  snapshotMonthLabel: string | null;
}

function Fund({
  id,
  label,
  balance,
  target,
  months,
  onMonthsChange,
}: {
  id: string;
  label: string;
  balance: number;
  target: number;
  months: number;
  onMonthsChange: (months: number) => void;
}) {
  const { hidden, canReveal, mask } = useAmountVisibility();
  const pct =
    target > 0 ? Math.min(100, Math.round((balance / target) * 100)) : 100;
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2">
        <h3 className="text-sm font-medium">{label}</h3>
        <p className="text-muted-foreground text-xs tabular-nums">
          {mask(formatSGD(balance))} of {mask(formatSGD(target))}
        </p>
      </div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={hidden ? undefined : pct}
        className="bg-muted h-2 w-full overflow-hidden rounded-full"
      >
        {!hidden && (
          <ProgressBar segments={[{ pct, className: 'fill-primary' }]} />
        )}
      </div>
      <Label htmlFor={id} className="pt-1 text-xs">
        {label} months
      </Label>
      <Input
        id={id}
        type="number"
        min={1}
        step={1}
        className="h-8 px-2 pointer-coarse:h-10 md:pointer-coarse:text-base"
        disabled={hidden}
        value={hidden ? '' : months || ''}
        onChange={(e) =>
          canReveal() && onMonthsChange(Number(e.target.value) || 0)
        }
      />
      <p className="text-muted-foreground text-xs">
        {mask(months)} months of expenses
      </p>
    </div>
  );
}

export function PlannerSafetyFunds({
  savings,
  bonds,
  emergencyTarget,
  warChestTarget,
  emergencyMonths,
  warChestMonths,
  onChange,
  snapshotMonthLabel,
}: PlannerSafetyFundsProps) {
  const { mask } = useAmountVisibility();
  const { remaining, move } = safetyFundsPosition({
    savings,
    bonds,
    emergencyTarget,
    warChestTarget,
  });

  return (
    <section className="space-y-4">
      <h2 className="text-base font-semibold">Safety funds</h2>
      <Fund
        id="planner-emergency-months"
        label="Emergency fund"
        balance={savings}
        target={emergencyTarget}
        months={emergencyMonths}
        onMonthsChange={(months) => onChange({ emergencyMonths: months })}
      />
      <Fund
        id="planner-war-chest-months"
        label="War chest"
        balance={bonds}
        target={warChestTarget}
        months={warChestMonths}
        onMonthsChange={(months) => onChange({ warChestMonths: months })}
      />
      <p className="text-muted-foreground text-xs">
        {snapshotMonthLabel === null
          ? 'Add a snapshot to track these.'
          : `Balances from your ${mask(snapshotMonthLabel)} snapshot: savings (emergency fund), bonds (war chest).`}
      </p>
      {move && (
        <p className="text-sm">
          {remaining > 0
            ? `Move ${mask(formatSGD(move.amount))} from ${move.from} to ${move.to}. ${mask(formatSGD(remaining))} more is still needed, and that is what the plan sets aside.`
            : `Move ${mask(formatSGD(move.amount))} from ${move.from} to ${move.to} to fill the ${FUND_NAMES[move.to]}.`}
        </p>
      )}
    </section>
  );
}

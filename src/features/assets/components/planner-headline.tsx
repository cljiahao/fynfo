'use client';

import { useAmountVisibility } from '@/features/privacy';
import { INCOME_ADD_RECORD_HREF } from '@/lib/constants/routes';
import { formatSGD } from '@/lib/utils/currency';
import Link from 'next/link';
import type { ReactNode } from 'react';

import { Button } from '@/components/ui/button';

import { HALF_CENT, safetyFullBy } from '../lib/safety-funds';
import type { SalaryPlan, ShortfallImpact } from '../lib/salary-plan';

const MONTH_FORMATTER = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  year: 'numeric',
});

export interface PlannerHeadlineProps {
  plan: SalaryPlan;
  hasSalary: boolean;
  /** What the safety funds still miss (`safetyFundsPosition().remaining`). */
  remaining: number;
  now: Date;
  /** Null unless the plan is over take-home. */
  impact: ShortfallImpact | null;
  impactMonths: number;
  householdNote?: ReactNode;
  /** The figure has no household deduction although one may be due. */
  beforeHousehold?: boolean;
  saveError: { isError: boolean; onRetry: () => void };
}

function HeadlineState({
  plan,
  hasSalary,
  remaining,
  now,
  impact,
  impactMonths,
}: Omit<
  PlannerHeadlineProps,
  'householdNote' | 'beforeHousehold' | 'saveError'
>) {
  const { hidden, mask } = useAmountVisibility();

  if (!hasSalary) {
    return (
      <Link
        href={INCOME_ADD_RECORD_HREF}
        className="inline-flex min-h-10 items-center text-sm underline underline-offset-2"
      >
        Add a salary record to see what you can invest
      </Link>
    );
  }

  // Float residue on an exactly used-up take-home must not read as over it.
  if (plan.householdShortfallAmt >= HALF_CENT) {
    return (
      <>
        <p className="text-2xl font-semibold">Nothing to invest this month</p>
        <div
          role="alert"
          className="border-destructive/40 bg-destructive/10 rounded-md border p-3 text-sm"
        >
          <p className="font-medium">
            {mask(formatSGD(plan.householdShortfallAmt))} a month{' '}
            {plan.householdAmt > 0
              ? 'drawn from savings'
              : 'over your take-home'}
          </p>
          {impact && (
            <p className="text-muted-foreground text-xs">
              Savings and investment are 0. Over {mask(impactMonths)} months
              this leaves {mask(impact.monthsCovered.toFixed(1))} of{' '}
              {mask(impact.emergencyMonths)} months of emergency fund.
            </p>
          )}
        </div>
      </>
    );
  }

  const short = remaining >= HALF_CENT;
  const nothingToInvest = short && plan.investmentAmt < HALF_CENT;
  const fullBy = safetyFullBy(remaining, plan.savingsAmt, now);
  const saving = plan.savingsAmt >= HALF_CENT;

  return (
    <>
      <p className="text-4xl font-semibold tracking-tight break-words tabular-nums">
        {mask(nothingToInvest ? '$0' : formatSGD(plan.investmentAmt))}
      </p>
      {!nothingToInvest && (
        <p className="text-muted-foreground text-sm">
          {mask(Math.round(plan.investmentPct * 100))}% of your{' '}
          {mask(formatSGD(plan.netAfterCpf))} take-home
        </p>
      )}
      {short && !saving && (
        <p className="text-sm">
          Nothing is left for your safety funds after the lines below.
        </p>
      )}
      {fullBy && (
        <>
          <p className="text-sm">
            {nothingToInvest
              ? `All ${mask(formatSGD(plan.savingsAmt))} spare goes to your safety funds first`
              : `${mask(formatSGD(plan.savingsAmt))} a month goes to your safety funds first`}
          </p>
          <p className="text-muted-foreground text-sm">
            Keep setting that aside and they are full in about{' '}
            {mask(fullBy.months)}{' '}
            {!hidden && fullBy.months === 1 ? 'month' : 'months'} (
            {mask(MONTH_FORMATTER.format(fullBy.month))}).
          </p>
        </>
      )}
    </>
  );
}

/** The plan's answer: what can be invested each month, or why nothing can. */
export function PlannerHeadline({
  householdNote,
  beforeHousehold,
  saveError,
  ...state
}: PlannerHeadlineProps) {
  const { hidden, canReveal } = useAmountVisibility();
  return (
    <div className="space-y-2">
      <h2 className="text-muted-foreground text-sm font-medium">
        You can invest each month
        {beforeHousehold && state.hasSalary && ', before household goals'}
      </h2>
      <HeadlineState {...state} />
      {saveError.isError && (
        <div role="alert" className="flex items-center gap-2">
          <p className="text-destructive text-sm">Could not save</p>
          <Button
            type="button"
            variant="outline"
            className="h-10"
            disabled={hidden}
            onClick={() => canReveal() && saveError.onRetry()}
          >
            Retry
          </Button>
        </div>
      )}
      {state.hasSalary && householdNote}
    </div>
  );
}

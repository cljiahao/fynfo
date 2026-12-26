'use client';

import { useAmountVisibility } from '@/features/privacy';

import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { TooltipProvider } from '@/components/ui/tooltip';
import { formatSGD, formatSGDWhole } from '@/lib/utils/currency';
import { saveLocal } from '@/lib/utils/local-store';
import { useEffect, useState } from 'react';
import {
  CASH_ALLOC_KEY,
  loadCashAlloc,
  loadRatios,
  RATIOS_KEY,
  useInvestmentBudgets,
} from '../hooks/use-investment-budgets';
import { type MarketBudgets } from '../lib/investment-math';
import type { SnapshotData } from '../types';
import { DeployableCashBreakdown } from './deployable-cash-breakdown';
import { MarketDeploymentCard } from './market-deployment-card';
import { MonthlyInvestmentTable } from './monthly-investment-table';

export type { MarketBudgets } from '../lib/investment-math';

interface InvestmentBreakdownProps {
  investmentAmount: number;
  emergencyFundGoal: number;
  warChestGoal: number;
  householdEarmark?: number;
  snapshot?: SnapshotData;
  onBudgetsChange?: (budgets: MarketBudgets | null) => void;
  /** Offered when there is nothing to invest. */
  onOpenPlan?: () => void;
}

export function InvestmentBreakdown({
  investmentAmount,
  emergencyFundGoal,
  warChestGoal,
  householdEarmark = 0,
  snapshot,
  onBudgetsChange,
  onOpenPlan,
}: InvestmentBreakdownProps) {
  const { mask, canReveal } = useAmountVisibility();
  const [ratios, setRatios] = useState(loadRatios);
  const [cashAlloc, setCashAlloc] = useState(loadCashAlloc);

  const updateRatio = (key: 'rsp' | 'us' | 'sg', v: number) =>
    canReveal() &&
    setRatios((p) => {
      const next = { ...p, [key]: v };
      saveLocal(RATIOS_KEY, next);
      return next;
    });

  const updateCashAlloc = (next: { sg: number; us: number }) => {
    if (!canReveal()) return;
    setCashAlloc(next);
    saveLocal(CASH_ALLOC_KEY, next);
  };

  const {
    breakdown: {
      totalRatio,
      rspMonthly,
      sgMonthly,
      usMonthly,
      sgQuarterly,
      usQuarterly,
      bondsSurplus,
      bondsShortfall,
      totalDeployable,
      sgCash,
      usCash,
      sgTarget,
      usTarget,
      sgAvailable,
      usAvailable,
      sgDeployPct,
      usDeployPct,
      budgets,
    },
    estimatesReady,
    holdings,
    sgEquity,
    usEquity,
    sgSpent,
    usSpent,
    usSpentSgd,
    currentSavings,
    currentBonds,
    quarter: { label: qLabel, daysLeft: qDaysLeft },
  } = useInvestmentBudgets({
    investmentAmount,
    emergencyFundGoal,
    warChestGoal,
    householdEarmark,
    snapshot,
    ratios,
    cashAlloc,
  });
  useEffect(() => {
    onBudgetsChange?.(estimatesReady ? budgets : null);
  }, [budgets, estimatesReady, onBudgetsChange]);

  // Callers render this only once their figures exist, so zero is a real result.
  if (investmentAmount <= 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Investment Breakdown</CardTitle>
          <CardDescription>Nothing to invest this month</CardDescription>
        </CardHeader>
        {onOpenPlan && (
          <CardContent>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onOpenPlan}
            >
              Open monthly plan
            </Button>
          </CardContent>
        )}
      </Card>
    );
  }

  const hasUndeployed = sgAvailable > 0 || usAvailable > 0;

  const markets = [
    {
      market: {
        label: 'SG',
        quarterly: sgQuarterly,
        spent: sgSpent,
        equity: sgEquity ?? 0,
        target: sgTarget,
        available: sgAvailable,
        deployPct: sgDeployPct,
      },
      cashAllocPct: cashAlloc.sg,
    },
    {
      market: {
        label: 'US',
        quarterly: usQuarterly,
        spent: usSpentSgd,
        equity: usEquity ?? 0,
        target: usTarget,
        available: usAvailable,
        deployPct: usDeployPct,
      },
      cashAllocPct: cashAlloc.us,
    },
  ];

  return (
    <TooltipProvider>
      <Card>
        <CardHeader>
          <CardTitle>Investment Breakdown</CardTitle>
          <CardDescription>
            How your monthly {mask(formatSGDWhole(investmentAmount))} is split
            and tracked
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          {/* Warning banner — top for visibility */}
          {estimatesReady && hasUndeployed && qDaysLeft <= 30 && (
            <div className="border-warning/30 bg-warning-subtle text-warning-strong rounded-md border p-3 text-xs">
              <p className="font-semibold">
                {qDaysLeft} days left in {qLabel}
              </p>
              <p className="mt-0.5">
                {sgAvailable > 0 &&
                  `SG: ${mask(formatSGD(sgAvailable))} undeployed. `}
                {usAvailable > 0 &&
                  `US: ${mask(formatSGD(usAvailable))} undeployed.`}
              </p>
            </div>
          )}

          {/* SG & US Market Cards */}
          {!estimatesReady && (
            <p role="status" className="text-warning text-sm">
              Investment targets unavailable until trade history, quotes and
              exchange rates are complete.
            </p>
          )}
          {estimatesReady &&
            (usSpent !== 0 ||
              holdings.some((holding) => holding.market === 'US')) && (
              <p className="text-muted-foreground text-sm">
                Deployment figures are SGD estimates using the current USD
                exchange rate, including past quarter spending.
              </p>
            )}
          {estimatesReady && (
            <div className="grid gap-4 sm:grid-cols-2">
              {markets.map((m) => (
                <MarketDeploymentCard
                  key={m.market.label}
                  market={m.market}
                  qLabel={qLabel}
                  qDaysLeft={qDaysLeft}
                  cashAllocPct={m.cashAllocPct}
                />
              ))}
            </div>
          )}

          {householdEarmark > 0 && (
            <p className="text-muted-foreground text-sm">
              {mask(formatSGD(householdEarmark))} of your spare savings is set
              aside for household goals.
            </p>
          )}

          {/* Two columns: Category Ratios | Deployable Cash */}
          <div className="grid gap-6 sm:grid-cols-2">
            <MonthlyInvestmentTable
              investmentAmount={investmentAmount}
              ratios={ratios}
              rspMonthly={rspMonthly}
              sgMonthly={sgMonthly}
              usMonthly={usMonthly}
              totalRatio={totalRatio}
              updateRatio={updateRatio}
            />

            {snapshot && (
              <DeployableCashBreakdown
                totalDeployable={totalDeployable}
                currentSavings={currentSavings}
                emergencyFundGoal={emergencyFundGoal}
                currentBonds={currentBonds}
                warChestGoal={warChestGoal}
                bondsShortfall={bondsShortfall}
                bondsSurplus={bondsSurplus}
                cashAlloc={cashAlloc}
                sgCash={sgCash}
                usCash={usCash}
                updateCashAlloc={updateCashAlloc}
              />
            )}
          </div>
        </CardContent>
      </Card>
    </TooltipProvider>
  );
}

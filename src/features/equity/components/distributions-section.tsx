'use client';

import { useAmountVisibility } from '@/features/privacy';

import { DashboardError } from '@/components/layout/dashboard-error';
import { Button } from '@/components/ui/button';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { Skeleton } from '@/components/ui/skeleton';
import { StatCard } from '@/components/widgets';
import { formatSGDWhole } from '@/lib/utils/currency';
import { Info, Plus, Sparkles } from 'lucide-react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { useDividends } from '../hooks/use-dividends';
import { useExchangeRate } from '../hooks/use-prices';
import { averageMonthlyTTM } from '../lib/dividend-breakdown';
import { dividendSummary, totalSGD } from '../lib/dividend-metrics';
import { validExchangeRate } from '../lib/valuation';
import type { DividendData, EquityTradeData } from '../types';
import { DividendFormDialog } from './dividend-form';
import { DividendIncomeChart } from './dividend-income-chart';
import { DividendScanDialog } from './dividend-scan-dialog';
import { DividendTable } from './dividend-table';
import { YieldOnCostTable } from './yield-on-cost-table';

interface DistributionsSectionProps {
  trades: EquityTradeData[];
}

export function DistributionsSection({ trades }: DistributionsSectionProps) {
  const { mask, canReveal } = useAmountVisibility();
  const {
    data: dividends,
    isPending,
    isError,
    isSuccess,
    refetch,
  } = useDividends();
  const historyReady = isSuccess && !isError;
  const {
    data: rate,
    isError: rateError,
    isLoading: rateLoading,
  } = useExchangeRate('USD', 'SGD');
  const usdSgdRate = !rateError && validExchangeRate(rate) ? rate : null;
  const rows = useMemo(() => dividends ?? [], [dividends]);

  const [formOpen, setFormOpen] = useState(false);
  const [editDividend, setEditDividend] = useState<DividendData | undefined>();

  const requiresRate = rows.some((row) => row.currency === 'USD');
  const convertedTotal =
    !requiresRate || usdSgdRate !== null
      ? totalSGD(rows, usdSgdRate ?? 1)
      : null;
  const conversionReady =
    convertedTotal !== null && Number.isFinite(convertedTotal);
  const asOf = new Date().toISOString().slice(0, 10);

  function handleAdd() {
    if (!canReveal()) {
      toast.info('Show amounts before editing.');
      return;
    }
    setEditDividend(undefined);
    setFormOpen(true);
  }

  function handleEdit(dividend: DividendData) {
    if (!canReveal()) {
      toast.info('Show amounts before editing.');
      return;
    }
    setEditDividend(dividend);
    setFormOpen(true);
  }

  const metrics = conversionReady
    ? dividendSummary(rows, usdSgdRate ?? 1, asOf)
    : null;

  return (
    <section aria-label="Dividends" className="min-w-0 space-y-6">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <DistributionScan
          key={historyReady ? 'ready' : 'unavailable'}
          ready={historyReady}
          trades={trades}
          existing={rows}
        />
        <Button
          size="sm"
          className="pointer-coarse:min-h-11"
          onClick={handleAdd}
        >
          <Plus className="size-4" />
          Add
        </Button>
      </div>

      {isPending ? (
        <div role="status" aria-label="Loading dividends" className="space-y-3">
          <p className="text-muted-foreground text-sm">Loading dividends…</p>
          <Skeleton className="h-24 w-full" />
        </div>
      ) : isError ? (
        <DashboardError
          compact
          title="Couldn’t load dividends"
          reset={() => void refetch()}
        />
      ) : rows.length === 0 ? (
        <DividendTable dividends={rows} onEdit={handleEdit} />
      ) : (
        <>
          {requiresRate && rateLoading ? (
            <div role="status" aria-label="Loading exchange rate">
              <Skeleton className="h-24 w-full" />
            </div>
          ) : !metrics ? (
            <p role="status" className="text-warning text-sm">
              Exchange rate unavailable. Totals and the chart are hidden; your
              payments are listed below.
            </p>
          ) : (
            <div className="flex items-start gap-2">
              <div className="grid min-w-0 flex-1 gap-x-4 sm:grid-cols-3">
                <StatCard
                  compact
                  label="Last 12 months"
                  value={mask(formatSGDWhole(metrics.trailing12m))}
                />
                <StatCard
                  compact
                  label="Monthly average"
                  value={mask(
                    formatSGDWhole(averageMonthlyTTM(metrics.trailing12m))
                  )}
                />
                <StatCard
                  compact
                  label="All time"
                  value={mask(formatSGDWhole(metrics.totalToDate))}
                />
              </div>
              {requiresRate && <RateInfo />}
            </div>
          )}

          {metrics && (
            <div className="space-y-2">
              <h3 className="text-sm font-semibold">By year</h3>
              <DividendIncomeChart
                dividends={rows}
                usdSgdRate={usdSgdRate ?? 1}
              />
            </div>
          )}

          <YieldOnCostTable
            trades={trades}
            dividends={rows}
            usdSgdRate={usdSgdRate}
            rateLoading={rateLoading}
            asOf={asOf}
          />

          <DividendTable dividends={rows} onEdit={handleEdit} />
        </>
      )}

      <DividendFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        trades={trades}
        editDividend={editDividend}
      />
    </section>
  );
}

function RateInfo() {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="text-muted-foreground size-11 shrink-0"
          aria-label="About these totals"
        >
          <Info aria-hidden className="size-4" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="text-sm">
        Totals in SGD use today&apos;s exchange rate, not the rate on each
        payment date.
      </PopoverContent>
    </Popover>
  );
}

function DistributionScan({
  ready,
  trades,
  existing,
}: {
  ready: boolean;
  trades: EquityTradeData[];
  existing: DividendData[];
}) {
  const { canReveal } = useAmountVisibility();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        size="sm"
        variant="outline"
        className="pointer-coarse:min-h-11"
        onClick={() => {
          if (!canReveal()) {
            toast.info('Show amounts before editing.');
            return;
          }
          setOpen(true);
        }}
        disabled={!ready || trades.length === 0}
      >
        <Sparkles className="size-4" />
        Scan
      </Button>
      {ready && (
        <DividendScanDialog
          open={open}
          onOpenChange={setOpen}
          trades={trades}
          existing={existing}
        />
      )}
    </>
  );
}

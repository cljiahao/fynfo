'use client';

import { useAmountVisibility } from '@/features/privacy';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { formatCurrency } from '@/lib/utils/currency';
import { Info } from 'lucide-react';
import { useMemo } from 'react';
import { VALUATION_MARKETS } from '../constants';
import { useStockPrices } from '../hooks/use-prices';
import {
  computeHoldings,
  holdingMarkets,
  investedBasis,
} from '../lib/holdings';
import { buildCashFlows, verifiedIRR } from '../lib/mwr';
import { marketValue, nativeCurrency } from '../lib/valuation';
import type { EquityTradeData } from '../types';

const TIME_ZONE = 'Asia/Singapore';

function formatPriceDay(time: string): string {
  const year = new Intl.DateTimeFormat('en-SG', {
    timeZone: TIME_ZONE,
    year: 'numeric',
  });
  const date = new Date(time);
  return date.toLocaleDateString('en-SG', {
    timeZone: TIME_ZONE,
    day: 'numeric',
    month: 'short',
    year: year.format(date) === year.format(new Date()) ? undefined : 'numeric',
  });
}

function formatPriceTime(time: string | number): string {
  return new Date(time).toLocaleString('en-SG', {
    timeZone: TIME_ZONE,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

interface PortfolioSummaryProps {
  trades: EquityTradeData[];
}

export function PortfolioSummary({ trades }: PortfolioSummaryProps) {
  const { hidden, mask } = useAmountVisibility();
  const holdings = useMemo(() => computeHoldings(trades), [trades]);
  const {
    data: prices,
    isLoading,
    isError,
    isFetching,
    isStale,
    dataUpdatedAt,
  } = useStockPrices(
    holdings.map((holding) => holding.ticker),
    holdingMarkets(holdings)
  );
  const markets = VALUATION_MARKETS.map((market) => {
    const rows = holdings.filter((holding) => holding.market === market);
    const currency = nativeCurrency(market);
    const invested = investedBasis(rows);
    const value = isError && rows.length > 0 ? null : marketValue(rows, prices);
    const flows =
      value === null ? [] : buildCashFlows(trades, rows, prices ?? {}, market);
    const result = verifiedIRR(flows);
    return {
      market,
      currency,
      invested,
      value,
      pnl:
        value === null ||
        invested === null ||
        !Number.isFinite(value - invested)
          ? null
          : value - invested,
      annualised: result !== null && Number.isFinite(result) ? result : null,
    };
  });
  const unavailable =
    holdings.length > 0 &&
    (isError || markets.some((market) => market.value === null));
  const sourceTimes = holdings
    .map((holding) => prices?.[holding.ticker]?.asOf)
    .filter((time): time is string => Boolean(time));
  const oldestSource =
    sourceTimes.length === holdings.length && sourceTimes.length > 0
      ? [...sourceTimes].sort()[0]
      : null;

  function amounts(key: 'invested' | 'value' | 'pnl' | 'annualised') {
    return markets.map((market) => {
      const amount = market[key];
      const signed = key === 'pnl' || key === 'annualised';
      return (
        <div
          key={market.market}
          className="flex items-baseline justify-between gap-3"
        >
          <span className="text-muted-foreground text-sm">
            {market.market} · {market.currency}
          </span>
          <span
            className={`text-lg font-semibold tabular-nums ${!hidden && signed && amount !== null ? (amount >= 0 ? 'text-gain' : 'text-loss') : ''}`}
          >
            {amount === null
              ? '—'
              : mask(
                  `${signed && amount >= 0 ? '+' : ''}${key === 'annualised' ? `${amount.toFixed(2)}%` : formatCurrency(amount, market.currency)}`
                )}
          </span>
        </div>
      );
    });
  }

  return (
    <div className="space-y-4">
      {holdings.length > 0 && (
        <div className="flex items-center gap-1">
          <p
            role="status"
            className={`text-sm ${!isLoading && unavailable ? 'text-warning' : 'text-muted-foreground'}`}
          >
            {isLoading
              ? 'Checking prices…'
              : unavailable
                ? 'Prices unavailable for some holdings. Incomplete market values and returns are hidden.'
                : `${oldestSource ? `Prices from ${formatPriceDay(oldestSource)}` : 'Price date unknown'}, may be delayed${isStale && !isFetching ? ' · waiting to refresh' : ''}`}
          </p>
          <Popover>
            <PopoverTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label="About these prices"
                className="text-muted-foreground relative after:absolute after:-inset-2.5 after:content-['']"
              >
                <Info />
              </Button>
            </PopoverTrigger>
            <PopoverContent className="space-y-2 text-sm">
              {dataUpdatedAt > 0 && (
                <p>Last checked: {formatPriceTime(dataUpdatedAt)}</p>
              )}
              {prices && (
                <p>
                  {oldestSource
                    ? `Oldest provider quote: ${formatPriceTime(oldestSource)}`
                    : 'Provider quote time unavailable.'}
                </p>
              )}
              {isFetching && <p>Updating quotes…</p>}
              <p className="text-muted-foreground">
                SGD and USD are shown separately. Returns exclude dividends and
                currency movements.
              </p>
            </PopoverContent>
          </Popover>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">
              Total Invested
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">{amounts('invested')}</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">Current Value</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">{amounts('value')}</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">
              Unrealised P&amp;L
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">{amounts('pnl')}</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">
              Annualised Return
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {amounts('annualised')}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

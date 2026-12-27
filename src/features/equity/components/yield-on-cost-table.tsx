'use client';

import { useAmountVisibility } from '@/features/privacy';

import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  SortableHeader,
  TableFrame,
  type SortDirection,
} from '@/components/widgets';
import { formatSGD } from '@/lib/utils/currency';
import { useMemo, useState } from 'react';
import {
  inTrailingYear,
  ttmDistributionsSGD,
  yieldOnCost,
} from '../lib/dividend-metrics';
import { computeHoldings } from '../lib/holdings';
import { finiteProduct, validExchangeRate } from '../lib/valuation';
import type { DividendData, EquityTradeData } from '../types';

interface YieldOnCostTableProps {
  trades: EquityTradeData[];
  dividends: DividendData[];
  usdSgdRate: number | null;
  rateLoading?: boolean;
  // ISO date
  asOf: string;
}

type SortKey = 'ticker' | 'income' | 'yield';

interface StockRow {
  ticker: string;
  ttm: number | null;
  yoc: number | null;
  // Waiting on the exchange rate, so not yet known to be uncalculable
  pending?: boolean;
}

function RatePlaceholder() {
  return (
    <>
      <Skeleton aria-hidden className="ml-auto h-4 w-16" />
      <span className="sr-only">Loading exchange rate</span>
    </>
  );
}

export function YieldOnCostTable({
  trades,
  dividends,
  usdSgdRate,
  rateLoading = false,
  asOf,
}: YieldOnCostTableProps) {
  const { mask } = useAmountVisibility();
  const [sortKey, setSortKey] = useState<SortKey>('yield');
  const [sortDir, setSortDir] = useState<SortDirection>('desc');

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'ticker' ? 'asc' : 'desc');
    }
  };

  const { held, rows, unpaid } = useMemo(() => {
    const held = computeHoldings(trades).map((h): StockRow => {
      const relevant = dividends.filter(
        (dividend) =>
          dividend.ticker.toUpperCase() === h.ticker &&
          inTrailingYear(dividend.date, asOf)
      );
      if (relevant.length === 0) return { ticker: h.ticker, ttm: 0, yoc: 0 };
      const requiresRate =
        h.market === 'US' ||
        relevant.some(
          (dividend) =>
            dividend.ticker.toUpperCase() === h.ticker &&
            dividend.currency === 'USD'
        );
      if (requiresRate && !validExchangeRate(usdSgdRate))
        return {
          ticker: h.ticker,
          ttm: null,
          yoc: null,
          pending: rateLoading,
        };
      const rate = usdSgdRate ?? 1;
      const ttm = ttmDistributionsSGD(relevant, h.ticker, rate, asOf);
      const costBasis =
        h.market === 'US' ? finiteProduct(h.costBasis, rate) : h.costBasis;
      if (
        !Number.isFinite(ttm) ||
        costBasis === null ||
        finiteProduct(costBasis, h.shares) === null
      )
        return { ticker: h.ticker, ttm: null, yoc: null };
      const yoc = yieldOnCost(ttm, { ...h, costBasis });
      return {
        ticker: h.ticker,
        ttm,
        yoc:
          Number.isFinite(yoc) && finiteProduct(yoc, 100) !== null ? yoc : null,
      };
    });
    const base = held.filter((row) => row.ttm === null || row.ttm > 0);
    const unpaid = held
      .filter((row) => row.ttm === 0)
      .map((row) => row.ticker)
      .sort((a, b) => a.localeCompare(b));

    const getValue = (r: (typeof base)[number]): string | number => {
      switch (sortKey) {
        case 'ticker':
          return r.ticker;
        case 'income':
          return r.ttm ?? -1;
        case 'yield':
          return r.yoc ?? -1;
      }
    };

    base.sort((a, b) => {
      const va = getValue(a);
      const vb = getValue(b);
      const cmp =
        typeof va === 'string'
          ? va.localeCompare(vb as string)
          : (va as number) - (vb as number);
      return sortDir === 'asc' ? cmp : -cmp;
    });
    return { held, rows: base, unpaid };
  }, [trades, dividends, usdSgdRate, rateLoading, asOf, sortKey, sortDir]);

  if (held.length === 0) return null;

  const unpaidLine = unpaid.length > 0 && (
    <p className="text-muted-foreground text-sm">
      No dividends in the last 12 months: {unpaid.join(', ')}.
    </p>
  );

  if (rows.length === 0) return unpaidLine;

  const sort = {
    activeKey: sortKey,
    direction: sortDir,
    onSort: toggleSort,
  };

  return (
    <TableFrame
      title="By stock"
      note="Yearly return: the last 12 months of dividends as a share of what you paid for the shares you hold."
      footer={unpaidLine}
    >
      <Table>
        <TableHeader>
          <TableRow>
            <SortableHeader {...sort} label="Stock" sortKey="ticker" />
            <SortableHeader
              {...sort}
              label="Last 12 months"
              sortKey="income"
              align="right"
            />
            <SortableHeader
              {...sort}
              label="Yearly return"
              sortKey="yield"
              align="right"
            />
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.ticker}>
              <TableCell className="font-medium">{r.ticker}</TableCell>
              <TableCell className="text-right tabular-nums">
                {r.pending ? (
                  <RatePlaceholder />
                ) : r.ttm === null ? (
                  'Calculation unavailable'
                ) : (
                  mask(formatSGD(r.ttm))
                )}
              </TableCell>
              <TableCell className="text-gain text-right font-semibold tabular-nums">
                {r.pending ? (
                  <RatePlaceholder />
                ) : r.yoc === null ? (
                  '—'
                ) : (
                  mask(`${(r.yoc * 100).toFixed(2)}%`)
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableFrame>
  );
}

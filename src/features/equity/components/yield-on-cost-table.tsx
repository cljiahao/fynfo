'use client';

import { useAmountVisibility } from '@/features/privacy';

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { EmptyState } from '@/components/widgets';
import { formatSGD } from '@/lib/utils/currency';
import { ArrowDown, ArrowUp, ArrowUpDown, PiggyBank } from 'lucide-react';
import { useMemo, useState } from 'react';
import { ttmDistributionsSGD, yieldOnCost } from '../lib/dividend-metrics';
import { computeHoldings } from '../lib/holdings';
import { finiteProduct, validExchangeRate } from '../lib/valuation';
import type { DividendData, EquityTradeData } from '../types';

interface YieldOnCostTableProps {
  trades: EquityTradeData[];
  dividends: DividendData[];
  usdSgdRate: number | null;
  // ISO date
  asOf: string;
}

type SortKey = 'ticker' | 'income' | 'yield';
type SortDir = 'asc' | 'desc';

export function YieldOnCostTable({
  trades,
  dividends,
  usdSgdRate,
  asOf,
}: YieldOnCostTableProps) {
  const { mask } = useAmountVisibility();
  const [sortKey, setSortKey] = useState<SortKey>('yield');
  const [sortDir, setSortDir] = useState<SortDir>('desc');

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'ticker' ? 'asc' : 'desc');
    }
  };

  const rows = useMemo(() => {
    const end = new Date(asOf).getTime();
    const start = new Date(asOf);
    start.setFullYear(start.getFullYear() - 1);
    const base = computeHoldings(trades)
      .map((h) => {
        const relevant = dividends.filter(
          (dividend) =>
            dividend.ticker.toUpperCase() === h.ticker &&
            new Date(dividend.date).getTime() > start.getTime() &&
            new Date(dividend.date).getTime() <= end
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
          return { ticker: h.ticker, ttm: null, yoc: null };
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
            Number.isFinite(yoc) && finiteProduct(yoc, 100) !== null
              ? yoc
              : null,
        };
      })
      .filter((row) => row.ttm === null || row.ttm > 0);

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

    return base.sort((a, b) => {
      const va = getValue(a);
      const vb = getValue(b);
      const cmp =
        typeof va === 'string'
          ? va.localeCompare(vb as string)
          : (va as number) - (vb as number);
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [trades, dividends, usdSgdRate, asOf, sortKey, sortDir]);

  if (rows.length === 0) {
    return (
      <EmptyState
        icon={PiggyBank}
        title="No yield-on-cost yet"
        description="Record distributions for tickers you still hold to see yield-on-cost."
        className="border-0"
      />
    );
  }

  const renderSortHeader = (
    label: string,
    col: SortKey,
    align: 'left' | 'right'
  ) => {
    const active = sortKey === col;
    return (
      <TableHead
        className={`hover:text-foreground cursor-pointer select-none ${align === 'left' ? 'text-left' : 'text-right'}`}
        onClick={() => toggleSort(col)}
      >
        <span
          className={`inline-flex items-center gap-0.5 ${align === 'right' ? 'justify-end' : ''}`}
        >
          {label}
          {active ? (
            sortDir === 'asc' ? (
              <ArrowUp className="size-3" />
            ) : (
              <ArrowDown className="size-3" />
            )
          ) : (
            <ArrowUpDown className="size-3 opacity-30" />
          )}
        </span>
      </TableHead>
    );
  };

  return (
    <Table>
      <TableHeader>
        <TableRow>
          {renderSortHeader('Ticker', 'ticker', 'left')}
          {renderSortHeader('Income (12m)', 'income', 'right')}
          {renderSortHeader('Yield on Cost', 'yield', 'right')}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => (
          <TableRow key={r.ticker}>
            <TableCell className="font-medium">{r.ticker}</TableCell>
            <TableCell className="text-right tabular-nums">
              {r.ttm === null
                ? 'Calculation unavailable'
                : mask(formatSGD(r.ttm))}
            </TableCell>
            <TableCell className="text-gain text-right font-semibold tabular-nums">
              {r.yoc === null ? '—' : mask(`${(r.yoc * 100).toFixed(2)}%`)}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

'use client';

import { useAmountVisibility } from '@/features/privacy';

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import {
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { SortableHeader, TableFrame } from '@/components/widgets';
import type { Holding } from '@/features/equity';
import {
  finiteProduct,
  holdingPrice,
  marketValue,
  validExchangeRate,
  type ValuationQuote,
} from '@/features/equity';
import { formatCount, formatCurrency } from '@/lib/utils/currency';
import { useMemo, useState } from 'react';

type SortKey = 'ticker' | 'current' | 'alloc' | 'target' | 'lacking' | 'shares';
type SortDir = 'asc' | 'desc';

export function MarketAllocationTable({
  title,
  holdings,
  prices,
  pricesLoading,
  allocations,
  onAllocationChange,
  currency,
  target,
  usdToSgd,
}: {
  title: string;
  holdings: Holding[];
  prices: Record<string, ValuationQuote> | undefined;
  pricesLoading: boolean;
  allocations: Record<string, number>;
  onAllocationChange: (ticker: string, pct: number) => void;
  currency: 'SGD' | 'USD';
  target: number | null;
  usdToSgd: number | null;
}) {
  const { hidden, mask, canReveal } = useAmountVisibility();
  const isSg = currency === 'SGD';

  // Target is in SGD from the breakdown. Convert to USD for US stocks.
  const rawTarget =
    target === null
      ? null
      : isSg
        ? target
        : validExchangeRate(usdToSgd)
          ? target / usdToSgd
          : null;
  const targetInCurrency =
    rawTarget !== null && Number.isFinite(rawTarget) ? rawTarget : null;
  const totalPortfolioValue = marketValue(holdings, prices);

  const [sortKey, setSortKey] = useState<SortKey>('ticker');
  const [sortDir, setSortDir] = useState<SortDir>('asc');

  const toggleSort = (key: SortKey) => {
    if (!canReveal()) return;
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'ticker' ? 'asc' : 'desc');
    }
  };

  // useMemo justified: computes derived row data (prices × shares, targets, lacking) for each holding
  const rows = useMemo(() => {
    return holdings.map((h) => {
      const price = holdingPrice(h, prices);
      const currentValue =
        price === null ? null : finiteProduct(h.shares, price);
      const alloc = allocations[h.ticker] ?? 0;
      const tickerTarget =
        targetInCurrency === null
          ? null
          : finiteProduct(targetInCurrency, alloc / 100);
      const difference =
        tickerTarget !== null && currentValue !== null
          ? tickerTarget - currentValue
          : null;
      const lacking =
        difference !== null && Number.isFinite(difference) ? difference : null;
      let sharesToBuy = 0;
      if (price !== null && price > 0 && lacking !== null && lacking > 0) {
        const raw = lacking / price;
        sharesToBuy = Number.isFinite(raw)
          ? isSg
            ? Math.floor(raw / 100) * 100
            : Math.floor(raw)
          : 0;
      }
      return {
        ticker: h.ticker,
        price,
        currentValue,
        alloc,
        tickerTarget,
        lacking,
        sharesToBuy,
      };
    });
  }, [holdings, prices, allocations, targetInCurrency, isSg]);

  // useMemo justified: re-sorts row array on sort key/direction change
  const sorted = useMemo(() => {
    const getValue = (r: (typeof rows)[number]) => {
      switch (sortKey) {
        case 'ticker':
          return r.ticker;
        case 'current':
          return r.currentValue ?? -1;
        case 'alloc':
          return r.alloc;
        case 'target':
          return r.tickerTarget ?? -1;
        case 'lacking':
          return r.lacking ?? -1;
        case 'shares':
          return r.sharesToBuy;
      }
    };
    return [...rows].sort((a, b) => {
      const va = getValue(a);
      const vb = getValue(b);
      const cmp =
        typeof va === 'string'
          ? va.localeCompare(vb as string)
          : (va as number) - (vb as number);
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [rows, sortKey, sortDir]);

  const totalAllocPct = rows.reduce((s, r) => s + r.alloc, 0);

  const sortProps = {
    activeKey: sortKey,
    direction: sortDir,
    onSort: toggleSort,
  };

  return (
    <Accordion type="single" collapsible>
      <AccordionItem value={title} className="rounded-lg border">
        <AccordionTrigger className="px-4 hover:no-underline">
          <div className="flex w-full items-center gap-3 text-sm">
            <span className="font-semibold">{title}</span>
            {pricesLoading && <Spinner className="size-3" />}
          </div>
        </AccordionTrigger>
        <AccordionContent className="!px-0 pb-0">
          <div className="px-4">
            <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs">
              <span>
                <span className="text-muted-foreground">Holdings: </span>
                <span className="font-semibold">
                  {totalPortfolioValue === null
                    ? 'Quotes unavailable'
                    : mask(formatCurrency(totalPortfolioValue, currency))}
                </span>
              </span>
              {targetInCurrency !== null && targetInCurrency > 0 && (
                <span>
                  <span className="text-muted-foreground">Target: </span>
                  <span className="text-chart-1 font-semibold">
                    {mask(formatCurrency(targetInCurrency, currency))}
                  </span>
                </span>
              )}
            </div>
            {targetInCurrency === null && (
              <p role="status" className="text-warning mb-3 text-sm">
                Target unavailable until complete quotes and exchange rates are
                loaded.
              </p>
            )}
          </div>
          <TableFrame flush className="border-t">
            <Table>
              <TableHeader>
                <TableRow>
                  <SortableHeader
                    label="Ticker"
                    sortKey="ticker"
                    {...sortProps}
                  />
                  <SortableHeader
                    label="Current"
                    sortKey="current"
                    align="right"
                    {...sortProps}
                  />
                  <SortableHeader
                    label="Alloc %"
                    sortKey="alloc"
                    align="right"
                    {...sortProps}
                  />
                  <SortableHeader
                    label="Target"
                    sortKey="target"
                    align="right"
                    {...sortProps}
                  />
                  <SortableHeader
                    label="Lacking"
                    sortKey="lacking"
                    align="right"
                    {...sortProps}
                  />
                  <SortableHeader
                    label="Shares"
                    sortKey="shares"
                    align="right"
                    {...sortProps}
                  />
                </TableRow>
              </TableHeader>
              <TableBody>
                {sorted.map((r) => (
                  <TableRow key={r.ticker}>
                    <TableCell className="font-mono font-medium">
                      {mask(r.ticker)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {r.currentValue !== null
                        ? mask(formatCurrency(r.currentValue, currency))
                        : '—'}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      <Input
                        disabled={hidden}
                        aria-label={
                          hidden ? 'Allocation' : `Allocation for ${r.ticker}`
                        }
                        type="number"
                        min="0"
                        max="100"
                        step="1"
                        className="border-input/50 ml-auto h-7 w-16 px-2 text-right text-xs tabular-nums pointer-coarse:h-11"
                        value={hidden ? '' : r.alloc || ''}
                        placeholder="0"
                        onChange={(e) =>
                          canReveal() &&
                          onAllocationChange(
                            r.ticker,
                            Number(e.target.value) || 0
                          )
                        }
                      />
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {mask(
                        r.alloc > 0 && r.tickerTarget !== null
                          ? formatCurrency(r.tickerTarget, currency)
                          : '—'
                      )}
                    </TableCell>
                    <TableCell
                      className={`text-right tabular-nums ${
                        !hidden &&
                        r.alloc > 0 &&
                        r.tickerTarget !== null &&
                        r.tickerTarget > 0 &&
                        r.lacking !== null
                          ? r.lacking <= 0
                            ? 'text-gain'
                            : r.lacking / r.tickerTarget > 0.2
                              ? 'bg-loss-subtle text-loss-strong'
                              : 'bg-warning-subtle text-warning-strong'
                          : ''
                      }`}
                    >
                      {mask(
                        r.alloc > 0 && r.lacking !== null
                          ? formatCurrency(r.lacking, currency)
                          : '—'
                      )}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {mask(
                        r.alloc > 0 && r.sharesToBuy > 0
                          ? formatCount(r.sharesToBuy)
                          : '—'
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
              {totalAllocPct > 0 && (
                <tfoot>
                  <TableRow className="border-t border-b-0">
                    <TableCell className="font-medium" colSpan={2}>
                      Total
                    </TableCell>
                    <TableCell
                      className={`text-right font-medium tabular-nums ${totalAllocPct !== 100 ? 'text-loss' : ''}`}
                    >
                      {mask(`${totalAllocPct}%`)}
                    </TableCell>
                    <TableCell colSpan={3} />
                  </TableRow>
                </tfoot>
              )}
            </Table>
          </TableFrame>
        </AccordionContent>
      </AccordionItem>
    </Accordion>
  );
}

'use client';

import { useAmountVisibility } from '@/features/privacy';

import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import {
  DataTable,
  EmptyState,
  TableFrame,
  useReturnFocus,
} from '@/components/widgets';
import { format } from 'date-fns/format';
import { parseISO } from 'date-fns/parseISO';
import { Coins } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { fetchDividends } from '../actions/price-actions';
import { MAX_PRICE_CONCURRENCY } from '../constants';
import { useCreateDividends } from '../hooks/use-dividends';
import {
  buildDividendScan,
  dividendScanMarkets,
  dividendScanTickers,
  type DividendCandidate,
  type DividendFeed,
  type DividendScanSkip,
} from '../lib/dividend-scan';

import type { DividendData, EquityTradeData } from '../types';

interface DividendScanDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  trades: EquityTradeData[];
  existing: DividendData[];
}

interface ScanRow extends DividendCandidate {
  selected: boolean;
}

export function DividendScanDialog({
  open,
  onOpenChange,
  trades,
  existing,
}: DividendScanDialogProps) {
  const { hidden, mask, canReveal, getHideEpoch, showAmounts } =
    useAmountVisibility();
  const returnFocus = useReturnFocus();
  const createMany = useCreateDividends();
  const [scanning, setScanning] = useState(false);
  const [scanFailed, setScanFailed] = useState(false);
  const [scanInterrupted, setScanInterrupted] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [rows, setRows] = useState<ScanRow[]>([]);
  const [skipped, setSkipped] = useState<DividendScanSkip[]>([]);

  useEffect(() => {
    if (!open || !canReveal()) return;
    const hideEpoch = getHideEpoch();
    let cancelled = false;

    async function scan() {
      setScanning(true);
      setScanFailed(false);
      setScanInterrupted(false);
      setRows([]);
      setSkipped([]);
      try {
        const tickers = dividendScanTickers(trades);
        const markets = dividendScanMarkets(trades);
        const feeds: Record<string, DividendFeed> = {};
        const fetchFailed: string[] = [];
        let cursor = 0;
        async function worker() {
          while (
            !cancelled &&
            canReveal() &&
            hideEpoch === getHideEpoch() &&
            cursor < tickers.length
          ) {
            const ticker = tickers[cursor++];
            try {
              feeds[ticker] = await fetchDividends(ticker, markets[ticker]);
            } catch {
              fetchFailed.push(ticker);
            }
          }
        }
        await Promise.all(
          Array.from(
            { length: Math.min(MAX_PRICE_CONCURRENCY, tickers.length) },
            worker
          )
        );
        if (cancelled) return;
        if (!canReveal() || hideEpoch !== getHideEpoch()) {
          setScanInterrupted(true);
          return;
        }
        if (tickers.length > 0 && fetchFailed.length === tickers.length) {
          setScanFailed(true);
          toast.error('Could not scan for distributions');
          return;
        }
        const { candidates, skipped: skips } = buildDividendScan(
          trades,
          feeds,
          existing,
          fetchFailed
        );
        setSkipped(skips);
        setRows(candidates.map((c) => ({ ...c, selected: true })));
      } catch {
        if (!cancelled) {
          setScanFailed(true);
          toast.error('Could not scan for distributions');
        }
      } finally {
        if (!cancelled) setScanning(false);
      }
    }

    void scan();
    return () => {
      cancelled = true;
    };
  }, [open, trades, existing, attempt, canReveal, getHideEpoch]);

  const selectedCount = rows.filter((r) => r.selected).length;

  function toggle(index: number) {
    if (!canReveal()) return;
    setRows((prev) =>
      prev.map((r, i) => (i === index ? { ...r, selected: !r.selected } : r))
    );
  }

  function setAmount(index: number, amount: number) {
    if (!canReveal()) return;
    setRows((prev) => prev.map((r, i) => (i === index ? { ...r, amount } : r)));
  }

  async function handleImport() {
    if (!canReveal()) return;
    const toAdd = rows
      .filter((r) => r.selected && Number.isFinite(r.amount) && r.amount > 0)
      .map((r) => ({
        ticker: r.ticker,
        date: r.date,
        amount: r.amount,
        currency: r.currency,
      }));
    if (toAdd.length === 0) {
      toast.error('Select at least one distribution');
      return;
    }
    try {
      await createMany.mutateAsync(toAdd);
      toast.success(
        canReveal()
          ? `Imported ${toAdd.length} distributions`
          : 'Distributions imported'
      );
      onOpenChange(false);
    } catch {
      toast.error('Failed to import distributions');
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-h-[85vh] overflow-y-auto sm:max-w-2xl"
        {...returnFocus}
      >
        <DialogHeader>
          <DialogTitle>Scan distributions</DialogTitle>
          <DialogDescription>
            Gross estimates from your trade history and the last five years of
            market data, including sold positions. Shares use trades before each
            ex-date. Dates are ex-dates, not confirmed payment dates. Review
            amounts against your received payments.
          </DialogDescription>
        </DialogHeader>

        {hidden && (
          <div role="status">
            <p>Show amounts before editing or scanning.</p>
            <Button onClick={showAmounts}>Show amounts</Button>
          </div>
        )}
        {scanning ? (
          <div className="text-muted-foreground flex items-center justify-center gap-2 py-12 text-sm">
            <Spinner size="sm" />
            Scanning your trade history…
          </div>
        ) : scanInterrupted ? (
          <div role="status" className="space-y-3 py-10 text-center">
            <p>
              Scan paused when amounts were hidden. Show amounts and scan again.
            </p>
            <Button
              variant="outline"
              disabled={hidden}
              onClick={() => {
                if (canReveal()) setAttempt((current) => current + 1);
              }}
            >
              Scan again
            </Button>
          </div>
        ) : scanFailed ? (
          <div
            role="alert"
            aria-label="Couldn’t scan distributions"
            className="space-y-3 py-10 text-center"
          >
            <p className="font-medium">Couldn’t scan distributions</p>
            <p className="text-muted-foreground text-sm">
              Market data is unavailable. Try again before reviewing estimates.
            </p>
            <Button
              variant="outline"
              onClick={() => setAttempt((current) => current + 1)}
            >
              Try again
            </Button>
          </div>
        ) : rows.length === 0 ? (
          <EmptyState
            icon={Coins}
            title="No new distributions found"
            description="No eligible new estimates in the returned market data. Compare against your received payments; source coverage may be incomplete."
            className="border-0"
          />
        ) : (
          <>
            <TableFrame>
              <DataTable
                rows={rows}
                getRowKey={(r) => `${r.ticker}-${r.date}`}
                columns={[
                  {
                    header: '',
                    className: 'w-8',
                    cell: (r) => (
                      <Checkbox
                        checked={r.selected}
                        disabled={hidden}
                        onCheckedChange={() => toggle(rows.indexOf(r))}
                        aria-label={`Include ${r.ticker} ${r.date}`}
                      />
                    ),
                  },
                  {
                    header: 'Ticker',
                    cell: (r) => (
                      <span className="font-medium">{r.ticker}</span>
                    ),
                  },
                  {
                    header: 'Ex-date',
                    className: 'whitespace-nowrap',
                    cell: (r) => format(parseISO(r.date), 'dd MMM yyyy'),
                  },
                  {
                    header: 'Shares',
                    align: 'right',
                    cell: (r) => mask(r.shares),
                  },
                  {
                    header: 'Amount',
                    align: 'right',
                    cell: (r) => (
                      <div className="flex items-center justify-end gap-1">
                        <Input
                          type="number"
                          step="0.01"
                          min="0"
                          value={hidden ? '' : r.amount}
                          disabled={hidden}
                          onChange={(e) =>
                            setAmount(
                              rows.indexOf(r),
                              Number(e.target.value) || 0
                            )
                          }
                          className="h-8 w-24 text-right"
                          aria-label={`Amount for ${r.ticker} ${r.date}`}
                        />
                        <span className="text-muted-foreground text-xs">
                          {r.currency}
                        </span>
                      </div>
                    ),
                  },
                ]}
              />
            </TableFrame>

            <Button
              onClick={handleImport}
              disabled={hidden || createMany.isPending || selectedCount === 0}
            >
              {createMany.isPending && <Spinner size="sm" />}
              Add {mask(selectedCount)} selected
            </Button>
          </>
        )}
        {!scanning && !scanFailed && !scanInterrupted && skipped.length > 0 && (
          <p role="status" className="text-muted-foreground text-sm">
            Skipped: {skipped.map((s) => s.ticker).join(', ')}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}

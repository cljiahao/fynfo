'use client';

import { AmountsHiddenNotice, useAmountVisibility } from '@/features/privacy';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  ConfirmDeleteDialog,
  DataTable,
  EmptyState,
  PaginationControls,
} from '@/components/widgets';
import { formatCurrency } from '@/lib/utils/currency';
import { format } from 'date-fns/format';
import { Pencil, Trash2, TrendingUp } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { useDeleteTrade } from '../hooks/use-equity';
import { resolveMarket } from '../lib/ticker-map';
import type { EquityTradeData } from '../types';

interface TradeTableProps {
  trades: EquityTradeData[];
  onEdit?: (trade: EquityTradeData) => void;
}

function TradeActionButtons({
  trade,
  onEdit,
}: {
  trade: EquityTradeData;
  onEdit?: (trade: EquityTradeData) => void;
}) {
  const { hidden, mask, canReveal } = useAmountVisibility();
  const [open, setOpen] = useState(false);
  const deleteMutation = useDeleteTrade();

  return (
    <div className="flex justify-center gap-1">
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          if (canReveal()) onEdit?.(trade);
          else toast.info('Show amounts before editing.');
        }}
        aria-label="Edit trade"
      >
        <Pencil className="size-4" />
      </Button>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => {
          if (canReveal()) setOpen(true);
          else toast.info('Show amounts before editing.');
        }}
        aria-label="Delete trade"
      >
        <Trash2 className="text-destructive size-4" />
      </Button>
      <ConfirmDeleteDialog
        open={open}
        onOpenChange={setOpen}
        title="Delete Trade"
        description={
          <>
            Delete {trade.action.toUpperCase()} {mask(trade.shares)}{' '}
            <span className="font-semibold">{trade.ticker}</span>? This cannot
            be undone.
          </>
        }
        isPending={deleteMutation.isPending}
        disabled={hidden}
        notice={<AmountsHiddenNotice />}
        onConfirm={async () => {
          if (!canReveal() || !trade.id) return;
          try {
            await deleteMutation.mutateAsync(trade.id);
            toast.success('Trade deleted');
          } catch {
            toast.error('Failed to delete trade');
          }
        }}
      />
    </div>
  );
}

function tradeCurrency(trade: EquityTradeData): 'SGD' | 'USD' {
  return resolveMarket(trade) === 'SG' ? 'SGD' : 'USD';
}

export function TradeTable({ trades, onEdit }: TradeTableProps) {
  const { mask } = useAmountVisibility();
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState<number>(10);
  const paged = trades.slice(page * pageSize, (page + 1) * pageSize);

  if (!trades.length) {
    return (
      <EmptyState
        icon={TrendingUp}
        title="No trades recorded yet"
        description="Add a trade to start tracking your equity portfolio."
      />
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Trade History</CardTitle>
        <CardDescription>
          Currency inferred from ticker mapping (SGD/USD); check your trade
          statement. No FX conversion.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <DataTable
          rows={paged}
          getRowKey={(t) => t.id ?? `${t.ticker}-${t.date}-${t.action}`}
          columns={[
            {
              header: 'Date',
              className: 'font-medium',
              cell: (t) => format(new Date(t.date), 'dd MMM yyyy'),
            },
            {
              header: 'Broker',
              align: 'center',
              cell: (t) => mask(t.broker),
            },
            {
              header: 'Ticker',
              align: 'center',
              className: 'font-mono font-medium',
              cell: (t) => t.ticker,
            },
            {
              header: 'Action',
              align: 'center',
              cell: (t) => (
                <Badge variant={t.action === 'buy' ? 'gain' : 'loss'}>
                  {t.action.toUpperCase()}
                </Badge>
              ),
            },
            {
              header: 'Shares',
              align: 'center',
              className: 'tabular-nums',
              cell: (t) => mask(t.shares),
            },
            {
              header: 'Price',
              align: 'center',
              className: 'tabular-nums',
              cell: (t) => mask(formatCurrency(t.price, tradeCurrency(t))),
            },
            {
              header: 'Fees',
              align: 'center',
              className: 'tabular-nums',
              cell: (t) =>
                mask(
                  t.fees > 0 ? formatCurrency(t.fees, tradeCurrency(t)) : '-'
                ),
            },
            {
              header: 'Gross value',
              align: 'center',
              className: 'font-semibold tabular-nums',
              cell: (t) => {
                const total = t.shares * t.price;
                return Number.isFinite(total)
                  ? mask(formatCurrency(total, tradeCurrency(t)))
                  : 'Unavailable';
              },
            },
            {
              header: 'Actions',
              align: 'center',
              cell: (t) => <TradeActionButtons trade={t} onEdit={onEdit} />,
            },
          ]}
        />

        {trades.length > 0 && (
          <PaginationControls
            page={page}
            pageSize={pageSize}
            total={trades.length}
            itemLabel="trade"
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
          />
        )}
      </CardContent>
    </Card>
  );
}

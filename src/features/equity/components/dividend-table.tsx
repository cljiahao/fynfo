'use client';

import { AmountsHiddenNotice, useAmountVisibility } from '@/features/privacy';

import { Button } from '@/components/ui/button';
import {
  ConfirmDeleteDialog,
  DataTable,
  EmptyState,
  PaginationControls,
} from '@/components/widgets';
import { formatCurrency } from '@/lib/utils/currency';
import { format } from 'date-fns/format';
import { Coins, Pencil, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { useDeleteDividend } from '../hooks/use-dividends';
import type { DividendData } from '../types';

interface DividendTableProps {
  dividends: DividendData[];
  onEdit?: (dividend: DividendData) => void;
}

function RowActions({
  dividend,
  onEdit,
}: {
  dividend: DividendData;
  onEdit?: (dividend: DividendData) => void;
}) {
  const { hidden, mask, canReveal } = useAmountVisibility();
  const [open, setOpen] = useState(false);
  const deleteMutation = useDeleteDividend();

  return (
    <div className="flex justify-end gap-1">
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          if (canReveal()) onEdit?.(dividend);
          else toast.info('Show amounts before editing.');
        }}
        aria-label="Edit distribution"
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
        aria-label="Delete distribution"
      >
        <Trash2 className="text-destructive size-4" />
      </Button>
      <ConfirmDeleteDialog
        open={open}
        onOpenChange={setOpen}
        title="Delete Distribution"
        description={
          <>
            Delete the{' '}
            {mask(formatCurrency(dividend.amount, dividend.currency))}{' '}
            <span className="font-semibold">{dividend.ticker}</span>{' '}
            distribution? This cannot be undone.
          </>
        }
        isPending={deleteMutation.isPending}
        disabled={hidden}
        notice={<AmountsHiddenNotice />}
        onConfirm={async () => {
          if (!canReveal() || !dividend.id) return;
          try {
            await deleteMutation.mutateAsync(dividend.id);
            toast.success('Distribution deleted');
          } catch {
            toast.error('Failed to delete distribution');
          }
        }}
      />
    </div>
  );
}

export function DividendTable({ dividends, onEdit }: DividendTableProps) {
  const { mask } = useAmountVisibility();
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState<number>(10);
  const paged = dividends.slice(page * pageSize, (page + 1) * pageSize);

  if (!dividends.length) {
    return (
      <EmptyState
        icon={Coins}
        title="No distributions recorded yet"
        description="Add a distribution to start tracking your passive income."
        className="border-0"
      />
    );
  }

  return (
    <>
      <DataTable
        rows={paged}
        getRowKey={(d) => d.id ?? `${d.ticker}-${d.date}`}
        columns={[
          {
            header: 'Date',
            cell: (d) => format(new Date(d.date), 'dd MMM yyyy'),
          },
          {
            header: 'Ticker',
            className: 'font-medium',
            cell: (d) => d.ticker,
          },
          {
            header: 'Amount',
            align: 'right',
            className: 'tabular-nums',
            cell: (d) => mask(formatCurrency(d.amount, d.currency)),
          },
          {
            header: 'Actions',
            align: 'right',
            cell: (d) => <RowActions dividend={d} onEdit={onEdit} />,
          },
        ]}
      />
      <PaginationControls
        page={page}
        pageSize={pageSize}
        total={dividends.length}
        itemLabel="distribution"
        onPageChange={setPage}
        onPageSizeChange={setPageSize}
      />
    </>
  );
}

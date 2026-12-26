'use client';

import { AmountsHiddenNotice, useAmountVisibility } from '@/features/privacy';

import {
  ConfirmDeleteDialog,
  DataTable,
  EmptyState,
  PaginationControls,
  RowActions,
  TableFrame,
} from '@/components/widgets';
import { formatCurrency } from '@/lib/utils/currency';
import { format } from 'date-fns/format';
import { Coins } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { useDeleteDividend } from '../hooks/use-dividends';
import { useReturnFocus } from '../hooks/use-return-focus';
import type { DividendData } from '../types';

interface DividendTableProps {
  dividends: DividendData[];
  onEdit?: (dividend: DividendData) => void;
}

function DividendActionButtons({
  dividend,
  onEdit,
}: {
  dividend: DividendData;
  onEdit?: (dividend: DividendData) => void;
}) {
  const { hidden, mask, canReveal } = useAmountVisibility();
  const [open, setOpen] = useState(false);
  const deleteMutation = useDeleteDividend();
  const rememberOpener = useReturnFocus(open);

  return (
    <>
      <RowActions
        edit={{
          label: 'Edit distribution',
          onClick: () => {
            if (canReveal()) onEdit?.(dividend);
            else toast.info('Show amounts before editing.');
          },
        }}
        remove={{
          label: 'Delete distribution',
          onClick: () => {
            if (!canReveal()) {
              toast.info('Show amounts before editing.');
              return;
            }
            rememberOpener();
            setOpen(true);
          },
        }}
      />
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
    </>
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
    <TableFrame
      footer={
        <PaginationControls
          page={page}
          pageSize={pageSize}
          total={dividends.length}
          itemLabel="distribution"
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
        />
      }
    >
      <DataTable
        rows={paged}
        getRowKey={(d) => d.id ?? `${d.ticker}-${d.date}`}
        columns={[
          {
            header: 'Date',
            className: 'whitespace-nowrap',
            cell: (d) => format(new Date(d.date), 'dd MMM yyyy'),
          },
          {
            header: 'Ticker',
            cell: (d) => <span className="font-medium">{d.ticker}</span>,
          },
          {
            header: 'Amount',
            align: 'right',
            cell: (d) => mask(formatCurrency(d.amount, d.currency)),
          },
          {
            header: 'Actions',
            actions: true,
            cell: (d) => <DividendActionButtons dividend={d} onEdit={onEdit} />,
          },
        ]}
      />
    </TableFrame>
  );
}

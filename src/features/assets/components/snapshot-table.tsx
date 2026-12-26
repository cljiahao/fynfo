'use client';

import { useAmountVisibility } from '@/features/privacy';

import { PAGE_ROUTES } from '@/lib/constants/routes';

import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  ConfirmDeleteDialog,
  EmptyState,
  PaginationControls,
  RowActions,
  TableFrame,
} from '@/components/widgets';
import { formatSGDWhole } from '@/lib/utils/currency';
import { formatRecordedMonth } from '@/lib/utils/month';
import { LineChart } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import {
  CATEGORIES,
  CATEGORY_LABELS,
  INVESTMENT_CATEGORIES,
} from '../constants';
import { useDeleteSnapshot, useReviewSnapshots } from '../hooks/use-snapshots';
import { calculateTotal } from '../lib/calculations';
import type {
  AssetCategory,
  SnapshotData,
  SnapshotRecord,
  SnapshotVersion,
} from '../types';

interface SnapshotTableProps {
  snapshots: SnapshotRecord[];
}

function sumCategory(
  entries: SnapshotData['entries'],
  category: AssetCategory
): number {
  return entries
    .filter((e) => e.category === category)
    .reduce((sum, e) => sum + e.amount, 0);
}

function sumCategories(
  entries: SnapshotData['entries'],
  categories: AssetCategory[]
): number {
  return entries
    .filter((e) => categories.includes(e.category))
    .reduce((sum, e) => sum + e.amount, 0);
}

const COMPACT_COLUMNS = [
  {
    label: 'Savings',
    getValue: (e: SnapshotData['entries']) => sumCategory(e, 'savings'),
  },
  {
    label: 'Bonds',
    getValue: (e: SnapshotData['entries']) => sumCategory(e, 'bonds'),
  },
  {
    label: 'Investment',
    getValue: (e: SnapshotData['entries']) =>
      sumCategories(e, INVESTMENT_CATEGORIES),
  },
  {
    label: 'Pension',
    getValue: (e: SnapshotData['entries']) => sumCategory(e, 'pension'),
  },
] as const;

const FULL_COLUMNS = CATEGORIES.map((category) => ({
  label: CATEGORY_LABELS[category],
  getValue: (e: SnapshotData['entries']) => sumCategory(e, category),
}));

function SnapshotActionButtons({ snapshot }: { snapshot: SnapshotRecord }) {
  const { hidden, canReveal } = useAmountVisibility();
  const { id } = snapshot;
  const [selected, setSelected] = useState<
    (SnapshotVersion & { id: string }) | null
  >(null);
  const [failure, setFailure] = useState<string | null>(null);
  const router = useRouter();
  const deleteMutation = useDeleteSnapshot();
  const review = useReviewSnapshots();

  return (
    <div className="space-y-2">
      <RowActions
        edit={{
          label: 'Edit monthly balance',
          disabled: hidden,
          onClick: () => {
            if (canReveal())
              router.push(
                `${PAGE_ROUTES.WEALTH}?view=history&add=snapshot&edit=${encodeURIComponent(id)}`
              );
          },
        }}
        remove={{
          label: 'Delete monthly balance',
          disabled: hidden || !!failure || review.isPending,
          onClick: () => {
            if (canReveal())
              setSelected({
                id,
                snapshotId: snapshot.snapshotId,
                revision: snapshot.revision,
              });
          },
        }}
      />
      <ConfirmDeleteDialog
        open={!!selected}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
        title="Delete monthly balance"
        description={
          <>
            Are you sure you want to delete the monthly balance for{' '}
            <span className="font-semibold">{formatRecordedMonth(id)}</span>?
            This action cannot be undone.
          </>
        }
        isPending={deleteMutation.isPending}
        onConfirm={async () => {
          if (!canReveal() || !selected || deleteMutation.isPending) return;
          try {
            const result = await deleteMutation.mutateAsync({
              id: selected.id,
              expectedVersion: {
                snapshotId: selected.snapshotId,
                revision: selected.revision,
              },
            });
            if (!result.ok)
              setFailure(
                'Monthly balance changed. Refresh balances before deleting.'
              );
            else toast.success(`Deleted ${formatRecordedMonth(selected.id)}`);
          } catch {
            setFailure(
              'Delete outcome is uncertain. Refresh balances before trying again.'
            );
          } finally {
            setSelected(null);
          }
        }}
      />
      {failure && (
        <div role="alert" className="text-warning text-xs">
          <p>{failure}</p>
          <Button
            variant="outline"
            size="sm"
            disabled={review.isPending}
            onClick={async () => {
              try {
                await review.mutateAsync();
                setFailure(null);
              } catch {
                setFailure(
                  'Could not refresh balances. Try again before deleting.'
                );
              }
            }}
          >
            {review.isPending ? 'Refreshing…' : 'Refresh balances'}
          </Button>
        </div>
      )}
    </div>
  );
}

function BalanceRows({
  columns,
  snapshots,
}: {
  columns: readonly {
    label: string;
    getValue: (entries: SnapshotData['entries']) => number;
  }[];
  snapshots: SnapshotRecord[];
}) {
  const { mask } = useAmountVisibility();

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Month</TableHead>
          {columns.map((col) => (
            <TableHead key={col.label} className="text-right">
              {col.label}
            </TableHead>
          ))}
          <TableHead className="text-right">Total</TableHead>
          <TableHead>
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {snapshots.map((s) => (
          <TableRow key={s.id}>
            <TableCell className="font-medium whitespace-nowrap">
              {formatRecordedMonth(s.id)}
            </TableCell>
            {columns.map((col) => {
              const amount = col.getValue(s.entries);
              return (
                <TableCell key={col.label} className="text-right tabular-nums">
                  {mask(amount > 0 ? formatSGDWhole(amount) : '—')}
                </TableCell>
              );
            })}
            <TableCell className="text-right font-semibold tabular-nums">
              {mask(formatSGDWhole(calculateTotal(s.entries)))}
            </TableCell>
            <TableCell className="text-right">
              <SnapshotActionButtons snapshot={s} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export function SnapshotTable({ snapshots }: SnapshotTableProps) {
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState<number>(10);

  if (!snapshots.length) {
    return (
      <EmptyState
        icon={LineChart}
        title="No monthly balances recorded yet"
        description="Add a monthly balance to start tracking your assets over time."
      />
    );
  }

  const reversed = [...snapshots].reverse();
  const paged = reversed.slice(page * pageSize, (page + 1) * pageSize);

  return (
    <TableFrame
      title="Monthly balances"
      footer={
        <PaginationControls
          page={page}
          pageSize={pageSize}
          total={reversed.length}
          itemLabel="monthly balance"
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
        />
      }
    >
      {/* Narrow screens group the categories so fewer columns scroll. */}
      <div className="hidden lg:block">
        <BalanceRows columns={FULL_COLUMNS} snapshots={paged} />
      </div>
      <div className="lg:hidden">
        <BalanceRows columns={COMPACT_COLUMNS} snapshots={paged} />
      </div>
    </TableFrame>
  );
}

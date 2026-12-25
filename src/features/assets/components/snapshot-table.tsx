'use client';

import { useAmountVisibility } from '@/features/privacy';

import { PAGE_ROUTES } from '@/lib/constants/routes';

import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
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
} from '@/components/widgets';
import { formatSGDWhole } from '@/lib/utils/currency';
import { LineChart, Pencil, Trash2 } from 'lucide-react';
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
      <div className="flex justify-center gap-1">
        <Button
          variant="outline"
          size="sm"
          onClick={() =>
            canReveal() &&
            router.push(
              `${PAGE_ROUTES.WEALTH}?add=snapshot&edit=${encodeURIComponent(id)}`
            )
          }
          disabled={hidden}
          aria-label="Edit monthly balance"
        >
          <Pencil className="size-4" />
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={() =>
            canReveal() &&
            setSelected({
              id,
              snapshotId: snapshot.snapshotId,
              revision: snapshot.revision,
            })
          }
          disabled={hidden || !!failure || review.isPending}
          aria-label="Delete monthly balance"
        >
          <Trash2 className="text-destructive size-4" />
        </Button>
        <ConfirmDeleteDialog
          open={!!selected}
          onOpenChange={(open) => {
            if (!open) setSelected(null);
          }}
          title="Delete monthly balance"
          description={
            <>
              Are you sure you want to delete the monthly balance for{' '}
              <span className="font-semibold">{id}</span>? This action cannot be
              undone.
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
              else toast.success(`Deleted ${selected.id}`);
            } catch {
              setFailure(
                'Delete outcome is uncertain. Refresh balances before trying again.'
              );
            } finally {
              setSelected(null);
            }
          }}
        />
      </div>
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

export function SnapshotTable({ snapshots }: SnapshotTableProps) {
  const { mask } = useAmountVisibility();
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
    <Card>
      <CardHeader>
        <CardTitle>Monthly balances</CardTitle>
        <CardDescription>Every month recorded</CardDescription>
      </CardHeader>
      <CardContent>
        {/* Full table - hidden on small screens */}
        <div className="hidden overflow-x-auto lg:block">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Month</TableHead>
                {CATEGORIES.map((cat) => (
                  <TableHead key={cat} className="text-center">
                    {CATEGORY_LABELS[cat]}
                  </TableHead>
                ))}
                <TableHead className="text-center">Total</TableHead>
                <TableHead className="text-center">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {paged.map((s) => {
                const total = calculateTotal(s.entries);
                return (
                  <TableRow key={s.id}>
                    <TableCell className="font-medium">{s.id}</TableCell>
                    {CATEGORIES.map((cat) => {
                      const amount = sumCategory(s.entries, cat);
                      return (
                        <TableCell
                          key={cat}
                          className="text-center tabular-nums"
                        >
                          {mask(amount > 0 ? formatSGDWhole(amount) : '-')}
                        </TableCell>
                      );
                    })}
                    <TableCell className="text-center font-semibold tabular-nums">
                      {mask(formatSGDWhole(total))}
                    </TableCell>
                    <TableCell className="text-center">
                      <SnapshotActionButtons snapshot={s} />
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>

        {/* Compact table - shown on small screens */}
        <div className="overflow-x-auto lg:hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Month</TableHead>
                {COMPACT_COLUMNS.map((col) => (
                  <TableHead key={col.label} className="text-center">
                    {col.label}
                  </TableHead>
                ))}
                <TableHead className="text-center">Total</TableHead>
                <TableHead className="text-center">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {paged.map((s) => {
                const total = calculateTotal(s.entries);
                return (
                  <TableRow key={s.id}>
                    <TableCell className="font-medium">{s.id}</TableCell>
                    {COMPACT_COLUMNS.map((col) => {
                      const amount = col.getValue(s.entries);
                      return (
                        <TableCell
                          key={col.label}
                          className="text-center tabular-nums"
                        >
                          {mask(amount > 0 ? formatSGDWhole(amount) : '-')}
                        </TableCell>
                      );
                    })}
                    <TableCell className="text-center font-semibold tabular-nums">
                      {mask(formatSGDWhole(total))}
                    </TableCell>
                    <TableCell className="text-center">
                      <SnapshotActionButtons snapshot={s} />
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>

        {reversed.length > 0 && (
          <PaginationControls
            page={page}
            pageSize={pageSize}
            total={reversed.length}
            itemLabel="monthly balance"
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
          />
        )}
      </CardContent>
    </Card>
  );
}

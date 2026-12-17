'use client';

import { useAmountVisibility } from '@/features/privacy';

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
import { formatSGD } from '@/lib/utils/currency';
import {
  ChevronDown,
  ChevronRight,
  Pencil,
  Trash2,
  Wallet,
} from 'lucide-react';
import { Fragment, useState } from 'react';
import { toast } from 'sonner';
import { useDeleteSalary, useSalaryRecords } from '../hooks/use-salary';
import { recurringByEmployer } from '../lib/income-aggregates';
import type { IncomeLineType, SalaryData } from '../types';

interface SalaryTableProps {
  onEdit?: (id: string) => void;
}

const TYPE_LABELS: Record<IncomeLineType, string> = {
  salary: 'Salary',
  bonus: 'Bonus',
  one_time: 'One-time',
};

/**
 * Months whose salary lines differ from the previous recorded month's, by
 * employer (normalized label) or amount. Months without salary lines are
 * skipped so a bonus-only month is not read as a pay change.
 */
export function salaryChangedMonths(
  records: readonly SalaryData[]
): Set<string> {
  const changed = new Set<string>();
  for (let i = 1; i < records.length; i += 1) {
    const current = recurringByEmployer(records[i].lines);
    if (current.size === 0) continue;
    const previous = recurringByEmployer(records[i - 1].lines);
    const same =
      current.size === previous.size &&
      [...current].every(
        ([employer, amount]) => previous.get(employer) === amount
      );
    if (!same) changed.add(records[i].id);
  }
  return changed;
}

function SalaryActionButtons({
  id,
  onEdit,
}: {
  id: string;
  onEdit?: (id: string) => void;
}) {
  const { hidden, canReveal } = useAmountVisibility();
  const [open, setOpen] = useState(false);
  const deleteMutation = useDeleteSalary();

  return (
    <div className="flex justify-center gap-1">
      <Button
        variant="outline"
        size="sm"
        disabled={hidden}
        onClick={() => {
          if (canReveal()) onEdit?.(id);
        }}
        aria-label="Edit salary record"
      >
        <Pencil className="size-4" />
      </Button>
      <Button
        variant="ghost"
        size="sm"
        disabled={hidden}
        onClick={() => {
          if (canReveal()) setOpen(true);
        }}
        aria-label="Delete salary record"
      >
        <Trash2 className="text-destructive size-4" />
      </Button>
      <ConfirmDeleteDialog
        open={open}
        onOpenChange={(next) => {
          if (next) deleteMutation.reset();
          setOpen(next);
        }}
        title="Delete Salary Record"
        description={
          <>
            Are you sure you want to delete the record for{' '}
            <span className="font-semibold">{id}</span>? This action cannot be
            undone.
          </>
        }
        isPending={deleteMutation.isPending}
        notice={
          deleteMutation.isError ? (
            <p role="alert" className="text-destructive text-sm">
              Failed to delete salary record
            </p>
          ) : undefined
        }
        onConfirm={async () => {
          if (!canReveal()) {
            toast.info('Show amounts before deleting salary records');
            return;
          }
          await deleteMutation.mutateAsync(id);
          toast.success(`Deleted ${id}`);
        }}
      />
    </div>
  );
}

export function SalaryTable({ onEdit }: SalaryTableProps) {
  const { hidden, mask } = useAmountVisibility();
  const { data: records } = useSalaryRecords();
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState<number>(10);

  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const changed = salaryChangedMonths(records ?? []);
  const reversed = [...(records ?? [])].reverse();
  const paged = reversed.slice(page * pageSize, (page + 1) * pageSize);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Salary History</CardTitle>
        <CardDescription>All monthly income records</CardDescription>
      </CardHeader>
      <CardContent>
        {hidden && (
          <p className="text-muted-foreground mb-3 text-sm">
            Show amounts before editing or deleting salary records.
          </p>
        )}
        {reversed.length === 0 ? (
          <EmptyState
            icon={Wallet}
            title="No salary records yet"
            description="Add your first record to track salary, tax, and CPF."
            className="border-0 py-8"
          />
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Month</TableHead>
                  <TableHead className="text-center">Recurring</TableHead>
                  <TableHead className="text-center">Bonus</TableHead>
                  <TableHead className="text-center">One-time</TableHead>
                  <TableHead className="text-center">Total</TableHead>
                  <TableHead className="text-center">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {paged.map((r) => {
                  const isOpen = expanded.has(r.id);
                  return (
                    <Fragment key={r.id}>
                      <TableRow>
                        <TableCell className="font-medium">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-auto gap-1 p-0 font-medium hover:bg-transparent"
                            aria-expanded={isOpen}
                            aria-label={`${isOpen ? 'Hide' : 'Show'} income lines for ${r.id}`}
                            onClick={() =>
                              setExpanded((prev) => {
                                const next = new Set(prev);
                                if (!next.delete(r.id)) next.add(r.id);
                                return next;
                              })
                            }
                          >
                            {isOpen ? (
                              <ChevronDown className="size-4" />
                            ) : (
                              <ChevronRight className="size-4" />
                            )}
                            {r.id}
                          </Button>
                          {changed.has(r.id) && (
                            <Badge
                              variant="secondary"
                              className="ml-1"
                              title="Salary amount or employer differs from the previous month"
                            >
                              Salary changed
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell className="text-center tabular-nums">
                          {mask(formatSGD(r.recurring))}
                        </TableCell>
                        <TableCell className="text-center tabular-nums">
                          {mask(r.bonus > 0 ? formatSGD(r.bonus) : '-')}
                        </TableCell>
                        <TableCell className="text-center tabular-nums">
                          {mask(r.oneTime > 0 ? formatSGD(r.oneTime) : '-')}
                        </TableCell>
                        <TableCell className="text-center font-semibold tabular-nums">
                          {mask(formatSGD(r.total))}
                        </TableCell>
                        <TableCell className="text-center">
                          <SalaryActionButtons id={r.id} onEdit={onEdit} />
                        </TableCell>
                      </TableRow>
                      {isOpen &&
                        r.lines.map((line) => (
                          <TableRow
                            key={line.id}
                            className="text-muted-foreground text-xs"
                          >
                            <TableCell className="py-1 pl-6">
                              {TYPE_LABELS[line.type]}
                            </TableCell>
                            <TableCell className="py-1 text-center" colSpan={3}>
                              {mask(line.label)}
                            </TableCell>
                            <TableCell className="py-1 text-center tabular-nums">
                              {mask(formatSGD(line.amount))}
                            </TableCell>
                            <TableCell />
                          </TableRow>
                        ))}
                    </Fragment>
                  );
                })}
              </TableBody>
            </Table>

            {reversed.length > 0 && (
              <PaginationControls
                page={page}
                pageSize={pageSize}
                total={reversed.length}
                itemLabel="record"
                onPageChange={setPage}
                onPageSizeChange={setPageSize}
              />
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

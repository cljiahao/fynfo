'use client';

import { useAmountVisibility } from '@/features/privacy';

import { Badge } from '@/components/ui/badge';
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
import { formatSGD } from '@/lib/utils/currency';
import { formatRecordedMonth } from '@/lib/utils/month';
import { ChevronDown, ChevronRight, Wallet } from 'lucide-react';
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
    <>
      <RowActions
        edit={{
          label: 'Edit salary record',
          disabled: hidden,
          onClick: () => {
            if (canReveal()) onEdit?.(id);
          },
        }}
        remove={{
          label: 'Delete salary record',
          disabled: hidden,
          onClick: () => {
            if (!canReveal()) return;
            deleteMutation.reset();
            setOpen(true);
          },
        }}
      />
      <ConfirmDeleteDialog
        open={open}
        onOpenChange={setOpen}
        title="Delete Salary Record"
        description={
          <>
            Are you sure you want to delete the record for{' '}
            <span className="font-semibold">{formatRecordedMonth(id)}</span>?
            This action cannot be undone.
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
          toast.success(`Deleted ${formatRecordedMonth(id)}`);
        }}
      />
    </>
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
    <TableFrame
      title="Salary History"
      note={
        hidden
          ? 'Show amounts before editing or deleting salary records.'
          : undefined
      }
      footer={
        reversed.length > 0 && (
          <PaginationControls
            page={page}
            pageSize={pageSize}
            total={reversed.length}
            itemLabel="record"
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
          />
        )
      }
    >
      {reversed.length === 0 ? (
        <EmptyState
          icon={Wallet}
          title="No salary records yet"
          description="Add your first record to track salary, tax, and CPF."
          className="border-0 py-8"
        />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Month</TableHead>
              <TableHead className="text-right">Recurring</TableHead>
              <TableHead className="text-right">Bonus</TableHead>
              <TableHead className="text-right">One-time</TableHead>
              <TableHead className="text-right">Total</TableHead>
              <TableHead>
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {paged.map((r) => {
              const isOpen = expanded.has(r.id);
              const month = formatRecordedMonth(r.id);
              return (
                <Fragment key={r.id}>
                  <TableRow>
                    <TableCell className="font-medium">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-auto gap-1 p-0 font-medium whitespace-nowrap hover:bg-transparent has-[>svg]:px-0 pointer-coarse:min-h-11"
                        aria-expanded={isOpen}
                        aria-label={`${isOpen ? 'Hide' : 'Show'} income lines for ${month}`}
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
                        {month}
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
                    <TableCell className="text-right tabular-nums">
                      {mask(formatSGD(r.recurring))}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {mask(r.bonus > 0 ? formatSGD(r.bonus) : '—')}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {mask(r.oneTime > 0 ? formatSGD(r.oneTime) : '—')}
                    </TableCell>
                    <TableCell className="text-right font-semibold tabular-nums">
                      {mask(formatSGD(r.total))}
                    </TableCell>
                    <TableCell className="text-right">
                      <SalaryActionButtons id={r.id} onEdit={onEdit} />
                    </TableCell>
                  </TableRow>
                  {isOpen &&
                    r.lines.map((line) => (
                      <TableRow
                        key={line.id}
                        className="text-muted-foreground text-xs"
                      >
                        <TableCell className="pl-6">
                          {TYPE_LABELS[line.type]}
                        </TableCell>
                        <TableCell colSpan={3}>{mask(line.label)}</TableCell>
                        <TableCell className="text-right tabular-nums">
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
      )}
    </TableFrame>
  );
}

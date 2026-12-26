'use client';

import { useAmountVisibility } from '@/features/privacy';
import { localToday } from '@/lib/dates';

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
  EmptyState,
  PaginationControls,
  SortableHeader,
  TableFrame,
} from '@/components/widgets';
import { format } from 'date-fns/format';
import { Receipt } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  useDeleteExpense,
  useDistinctPeople,
  useExpenses,
  useUpsertExpense,
} from '../hooks/use-expenses';
import {
  expenseMonths,
  filterExpenses,
  sortExpenses,
  type SortDir,
  type SortKey,
} from '../lib/expense-table';
import { generateId, isSpendingRecord } from '../lib/utils';
import type { ExpenseData } from '../types';
import { EditableRow } from './editable-expense-row';
import {
  DEFAULT_FILTERS,
  ExpenseTableToolbar,
  type ToolbarFilters,
} from './expense-table-toolbar';

const EMPTY_ROW: ExpenseData = {
  id: '',
  date: '',
  type: 'food_drink',
  item: '',
  info: '',
  amount: 0,
  splitType: 'self',
  splits: [],
};

export function ExpenseTable({
  onReuse,
}: {
  onReuse?: (expense: ExpenseData, origin: HTMLButtonElement) => void;
}) {
  const { hidden, canReveal } = useAmountVisibility();
  const { data: expenses, isLoading } = useExpenses();
  const { data: people } = useDistinctPeople();
  const upsert = useUpsertExpense();
  const remove = useDeleteExpense();
  const [newRows, setNewRows] = useState<ExpenseData[]>([]);
  const lifetime = useRef({ active: true });
  useEffect(() => {
    const instance = { active: true };
    lifetime.current = instance;
    return () => {
      instance.active = false;
    };
  }, []);

  const [filters, setFilters] = useState<ToolbarFilters>(DEFAULT_FILTERS);
  // Read when a save settles, which may be after the filter has changed.
  const showFilterRef = useRef(filters.showFilter);
  useEffect(() => {
    showFilterRef.current = filters.showFilter;
  }, [filters.showFilter]);

  // Saving is optimistic, so a row is filtered and sorted by its pre-save values
  // until the save settles; unmounting it early would lose the typed values if
  // the save failed.
  const [pinned, setPinned] = useState<
    Record<string, { row: ExpenseData; saves: number }>
  >({});

  const [sortKey, setSortKey] = useState<SortKey>('date');
  const [sortDir, setSortDir] = useState<SortDir>('desc');

  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState<number>(25);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'date' || key === 'amount' ? 'desc' : 'asc');
    }
    setPage(0);
  };

  const changeFilters = (patch: Partial<ToolbarFilters>) => {
    setFilters((prev) => ({ ...prev, ...patch }));
    setPage(0);
  };

  const draftIds = new Set(newRows.map((row) => row.id));
  const persisted = (expenses ?? []).filter((row) => !draftIds.has(row.id));
  const placed = persisted.map((row) => pinned[row.id]?.row ?? row);
  // Rows render live values: one that remounts mid-save copies them into its
  // draft for good.
  const live = new Map(persisted.map((row) => [row.id, row]));
  // A hidden search must not narrow the rows, or the result would reveal a match.
  const applied = hidden ? { ...filters, searchQuery: '' } : filters;
  const filtered = filterExpenses(placed, applied);
  const hiddenMatches =
    applied.searchQuery.trim() &&
    applied.showFilter === 'spending' &&
    filtered.length === 0
      ? filterExpenses(placed, { ...applied, showFilter: 'hidden' }).length
      : 0;
  const sorted = sortExpenses(filtered, sortKey, sortDir);
  const lastPage = Math.max(Math.ceil(sorted.length / pageSize) - 1, 0);
  const currentPage = Math.min(page, lastPage);
  const paginated = sorted.slice(
    currentPage * pageSize,
    (currentPage + 1) * pageSize
  );

  const months = expenseMonths(expenses ?? []);
  // The selection stays listed after its last record moves or is deleted.
  if (filters.monthFilter !== 'all' && !months.includes(filters.monthFilter))
    months.push(filters.monthFilter);

  const pin = (id: string) => {
    const current = persisted.find((row) => row.id === id);
    if (!current) return;
    setPinned((prev) => ({
      ...prev,
      [id]: prev[id]
        ? { ...prev[id], saves: prev[id].saves + 1 }
        : { row: current, saves: 1 },
    }));
  };
  const unpin = (id: string) => {
    setPinned((prev) => {
      const entry = prev[id];
      if (!entry) return prev;
      const next = { ...prev };
      if (entry.saves > 1) next[id] = { ...entry, saves: entry.saves - 1 };
      else delete next[id];
      return next;
    });
  };

  const addRow = () => {
    if (!canReveal()) return;
    const row = {
      ...EMPTY_ROW,
      id: generateId(),
      date: localToday(),
    };
    setNewRows((prev) => [...prev, row]);
  };

  const handleSave = async (data: ExpenseData) => {
    if (!canReveal()) return false;
    const instance = lifetime.current;
    pin(data.id);
    try {
      await upsert.mutateAsync(data);
      if (!instance.active) return;
      setNewRows((prev) => prev.filter((row) => row.id !== data.id));
      if (!isSpendingRecord(data) && showFilterRef.current === 'spending') {
        toast.success('Expense saved and moved out of this list', {
          action: {
            label: 'Show',
            onClick: () => changeFilters({ showFilter: 'all' }),
          },
        });
      } else {
        toast.success('Expense saved');
      }
    } catch {
      if (instance.active) toast.error('Failed to save expense');
      return false;
    } finally {
      if (instance.active) unpin(data.id);
    }
  };

  const handleDelete = async (id: string) => {
    if (!canReveal()) return;
    const instance = lifetime.current;
    try {
      await remove.mutateAsync(id);
      if (instance.active) toast.success('Expense deleted');
    } catch {
      if (instance.active) toast.error('Failed to delete');
    }
  };

  const cancelNewRow = (id: string) => {
    setNewRows((prev) => prev.filter((row) => row.id !== id));
  };

  if (isLoading) {
    return null;
  }

  return (
    <div className="space-y-3">
      <ExpenseTableToolbar
        filters={filters}
        months={months}
        onFiltersChange={changeFilters}
        onAddRow={addRow}
      />

      <TableFrame
        // Phone cards carry their own borders, and their lists must not be cut.
        className="max-md:[&_[data-slot=table-container]]:overflow-visible max-md:[&>[data-slot=table-frame-box]]:overflow-visible max-md:[&>[data-slot=table-frame-box]]:border-0"
        footer={
          filtered.length > 0 && (
            <PaginationControls
              page={currentPage}
              pageSize={pageSize}
              total={sorted.length}
              itemLabel="expense"
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
            />
          )
        }
      >
        <Table className="table-fixed max-md:block md:min-w-[1100px]">
          <colgroup className="max-md:hidden">
            <col className="w-[150px]" />
            <col className="w-[150px]" />
            <col className="w-[130px]" />
            <col className="w-[170px]" />
            <col />
            <col className="w-[110px]" />
            <col className="w-[200px]" />
          </colgroup>
          <TableHeader className="max-md:hidden">
            <TableRow>
              <SortableHeader
                label="Date"
                sortKey="date"
                activeKey={sortKey}
                direction={sortDir}
                onSort={toggleSort}
              />
              <SortableHeader
                label="Category"
                sortKey="type"
                activeKey={sortKey}
                direction={sortDir}
                onSort={toggleSort}
              />
              <TableHead>Kind</TableHead>
              <SortableHeader
                label="Item"
                sortKey="item"
                activeKey={sortKey}
                direction={sortDir}
                onSort={toggleSort}
              />
              <TableHead>Info</TableHead>
              <SortableHeader
                label="Amount"
                sortKey="amount"
                activeKey={sortKey}
                direction={sortDir}
                onSort={toggleSort}
                align="right"
              />
              <SortableHeader
                label="Split & actions"
                sortKey="splitType"
                activeKey={sortKey}
                direction={sortDir}
                onSort={toggleSort}
              />
            </TableRow>
          </TableHeader>
          <TableBody className="max-md:block max-md:space-y-3 max-md:[&_tr:last-child]:border">
            {newRows.map((row) => (
              <EditableRow
                key={`new-${row.id}`}
                row={row}
                isNew
                peopleSuggestions={people ?? []}
                onSave={handleSave}
                onDelete={handleDelete}
                onCancel={() => cancelNewRow(row.id)}
              />
            ))}
            {paginated.map(({ id }) => {
              const expense = live.get(id)!;
              return (
                <EditableRow
                  key={id}
                  row={{
                    ...expense,
                    date: format(new Date(expense.date), 'yyyy-MM-dd'),
                  }}
                  isNew={false}
                  peopleSuggestions={people ?? []}
                  onSave={handleSave}
                  onDelete={handleDelete}
                  onReuse={onReuse}
                />
              );
            })}
            {filtered.length === 0 &&
              (newRows.length === 0 || hiddenMatches > 0) && (
                <TableRow className="hover:!bg-transparent max-md:block">
                  <TableCell colSpan={7} className="py-10 max-md:block">
                    {(expenses ?? []).length === 0 ? (
                      <EmptyState
                        icon={Receipt}
                        title="No expenses yet"
                        description='Click "Add Expense" to get started.'
                        className="border-0"
                      />
                    ) : hiddenMatches > 0 ? (
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        <p className="text-muted-foreground text-sm">
                          {hiddenMatches === 1
                            ? '1 match is'
                            : `${hiddenMatches} matches are`}{' '}
                          hidden in transfers and repayments.
                        </p>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => changeFilters({ showFilter: 'all' })}
                        >
                          Show
                        </Button>
                      </div>
                    ) : (
                      <p className="text-muted-foreground text-center text-sm">
                        No expenses match your filters.
                      </p>
                    )}
                  </TableCell>
                </TableRow>
              )}
          </TableBody>
        </Table>
      </TableFrame>
    </div>
  );
}

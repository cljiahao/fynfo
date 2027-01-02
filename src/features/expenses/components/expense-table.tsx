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
import {
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type Ref,
} from 'react';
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
  filtersHiding,
  sortExpenses,
  type SortDir,
  type SortKey,
} from '../lib/expense-table';
import { releaseToastFocus } from '../lib/release-toast-focus';
import { generateId } from '../lib/utils';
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

const rowDomId = (id: string) => `expense-row-${id}`;
const HIGHLIGHT_MS = 2500;

export interface ExpenseTableHandle {
  /** Whether the current filters keep this expense out of the list. */
  hides: (expense: ExpenseData) => boolean;
  /** Clears what hides the expense, then pages, scrolls and focuses to it. */
  show: (id: string) => void;
}

export function ExpenseTable({
  ref,
  onReuse,
  target,
  onTargetDone,
  onShow,
}: {
  ref?: Ref<ExpenseTableHandle>;
  onReuse?: (expense: ExpenseData, origin: HTMLButtonElement) => void;
  /** Expense to open at, e.g. from the URL. */
  target?: string | null;
  onTargetDone?: () => void;
  /** Takes over the Show action of a save toast. */
  onShow?: (id: string) => void;
}) {
  const { hidden, canReveal } = useAmountVisibility();
  const { data: expenses, isLoading, isFetching, refetch } = useExpenses();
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
  // Read when a save settles, which may be after the filters have changed.
  const filtersRef = useRef(filters);
  useEffect(() => {
    filtersRef.current = filters;
  }, [filters]);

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

  // A save settles later, so its Show action must not use a stale URL builder.
  const showRef = useRef(onShow);
  useEffect(() => {
    showRef.current = onShow;
  });
  // A layout effect, so it is current when a removed row's cleanup reads it.
  const savedIds = useRef<ReadonlySet<string>>(new Set());
  useLayoutEffect(() => {
    savedIds.current = new Set((expenses ?? []).map((row) => row.id));
  });
  const stillSaved = (id: string) => savedIds.current.has(id);

  const hides = (expense: ExpenseData) => {
    const current = filtersRef.current;
    const shown = canReveal() ? current : { ...current, searchQuery: '' };
    return Object.keys(filtersHiding(expense, shown)).length > 0;
  };

  const [requested, setRequested] = useState<string | null>(null);
  useImperativeHandle(ref, () => ({ hides, show: setRequested }));
  const wanted = target ?? requested;
  const [highlight, setHighlight] = useState<{ id: string } | null>(null);
  // The URL drops its param a moment after the jump, which must not repeat it.
  const handled = useRef<string | null>(null);
  const lookup = useRef<{ id: string; done: boolean } | null>(null);
  const [, setLookups] = useState(0);

  useEffect(() => {
    if (!wanted) {
      handled.current = null;
      lookup.current = null;
      return;
    }
    if (isLoading || handled.current === wanted) return;
    const finish = () => {
      handled.current = wanted;
      lookup.current = null;
      setRequested(null);
      onTargetDone?.();
    };
    const found = persisted.find((row) => row.id === wanted);
    if (!found) {
      if (isFetching) return;
      // A just-captured expense can be newer than the cached list.
      if (lookup.current?.id !== wanted) {
        const request = { id: wanted, done: false };
        lookup.current = request;
        void Promise.resolve(refetch()).finally(() => {
          request.done = true;
          setLookups((count) => count + 1);
        });
        return;
      }
      if (!lookup.current.done) return;
      toast.error('That expense no longer exists');
      finish();
      return;
    }
    // A frame later, so a closing menu or dialog has finished moving focus.
    const frame = requestAnimationFrame(() => {
      const next = { ...filters, ...filtersHiding(found, filters) };
      const list = sortExpenses(
        filterExpenses(placed, hidden ? { ...next, searchQuery: '' } : next),
        sortKey,
        sortDir
      );
      const index = list.findIndex((row) => row.id === wanted);
      setFilters(next as ToolbarFilters);
      setPage(Math.max(Math.floor(index / pageSize), 0));
      setHighlight({ id: wanted });
      finish();
    });
    return () => cancelAnimationFrame(frame);
  });

  useEffect(() => {
    if (!highlight) return;
    const row = document.getElementById(rowDomId(highlight.id));
    if (row) {
      // Focusable only while it holds focus, so a click on a cell's padding
      // still leaves the row and saves it.
      row.tabIndex = -1;
      row.addEventListener('blur', () => row.removeAttribute('tabindex'), {
        once: true,
      });
      row.focus({ preventScroll: true });
      const still = window.matchMedia?.(
        '(prefers-reduced-motion: reduce)'
      ).matches;
      row.scrollIntoView?.({
        block: 'center',
        behavior: still ? 'auto' : 'smooth',
      });
    }
    const timer = setTimeout(() => setHighlight(null), HIGHLIGHT_MS);
    return () => clearTimeout(timer);
  }, [highlight]);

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
      const added = draftIds.has(data.id);
      setNewRows((prev) => prev.filter((row) => row.id !== data.id));
      if (hides(data)) {
        toast.success(
          added
            ? 'Expense saved, but the filters hide it'
            : 'Expense saved and moved out of this list',
          {
            action: {
              label: 'Show',
              onClick: () => {
                releaseToastFocus();
                (showRef.current ?? setRequested)(data.id);
              },
            },
          }
        );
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

      {/* Touch screens have no hover to explain the line on a captured row. */}
      {paginated.some((row) => row.capture) && (
        <p className="text-muted-foreground flex items-center gap-2 text-xs">
          <span aria-hidden className="bg-brand h-3.5 w-[3px] shrink-0" />
          Captured from Apple Pay
        </p>
      )}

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
            <col className="w-[196px]" />
            <col />
            <col className="w-[144px]" />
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
                  domId={rowDomId(id)}
                  highlighted={highlight?.id === id}
                  stillSaved={stillSaved}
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

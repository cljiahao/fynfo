import { EXPENSE_KIND_LABELS, EXPENSE_TYPE_LABELS } from '../constants';
import type { ExpenseData } from '../types';
import { isSpendingRecord } from './utils';

export type SortKey = 'date' | 'type' | 'item' | 'amount' | 'splitType';
export type SortDir = 'asc' | 'desc';
/** `hidden` is transfers and card repayments only. */
export type ShowFilter = 'spending' | 'hidden' | 'all';
/** `captured` is Apple Pay only; imported and typed rows are `other`. */
export type SourceFilter = 'all' | 'captured' | 'other';

export interface ExpenseFilters {
  searchQuery: string;
  typeFilter: string;
  splitFilter: string;
  /** `yyyy-MM`, or `all`. */
  monthFilter?: string;
  showFilter?: ShowFilter;
  sourceFilter?: SourceFilter;
}

// Newline-joined so a search word can never match across two fields.
function searchText(e: ExpenseData): string {
  return [
    e.item,
    e.info,
    EXPENSE_TYPE_LABELS[e.type],
    EXPENSE_KIND_LABELS[e.kind ?? 'expense'],
    ...e.splits.map((s) => s.person),
    e.amount.toFixed(2),
  ]
    .join('\n')
    .toLowerCase();
}

export function filterExpenses(
  expenses: ExpenseData[],
  {
    searchQuery,
    typeFilter,
    splitFilter,
    monthFilter = 'all',
    showFilter = 'all',
    sourceFilter = 'all',
  }: ExpenseFilters
): ExpenseData[] {
  const words = searchQuery.toLowerCase().split(/\s+/).filter(Boolean);
  return expenses.filter((e) => {
    if (
      showFilter !== 'all' &&
      isSpendingRecord(e) !== (showFilter === 'spending')
    )
      return false;
    if (
      sourceFilter !== 'all' &&
      Boolean(e.capture) !== (sourceFilter === 'captured')
    )
      return false;
    if (typeFilter !== 'all' && e.type !== typeFilter) return false;
    if (splitFilter !== 'all' && e.splitType !== splitFilter) return false;
    if (monthFilter !== 'all' && !e.date.startsWith(monthFilter)) return false;
    if (words.length === 0) return true;
    const text = searchText(e);
    return words.every((word) => text.includes(word));
  });
}

const UNFILTERED: Required<ExpenseFilters> = {
  searchQuery: '',
  typeFilter: 'all',
  splitFilter: 'all',
  monthFilter: 'all',
  showFilter: 'all',
  sourceFilter: 'all',
};

/** The filter changes needed to show `expense`; empty when it already shows. */
export function filtersHiding(
  expense: ExpenseData,
  filters: ExpenseFilters
): Partial<ExpenseFilters> {
  const patch: Partial<ExpenseFilters> = {};
  for (const key of Object.keys(UNFILTERED) as (keyof ExpenseFilters)[]) {
    const alone = { ...UNFILTERED, [key]: filters[key] ?? UNFILTERED[key] };
    if (filterExpenses([expense], alone).length === 0)
      Object.assign(patch, { [key]: UNFILTERED[key] });
  }
  return patch;
}

/** Every month with a record, newest first. */
export function expenseMonths(expenses: ExpenseData[]): string[] {
  return [...new Set(expenses.map((e) => e.date.slice(0, 7)))].sort().reverse();
}

/** Stable sort by the given column/direction (does not mutate the input). */
export function sortExpenses(
  list: ExpenseData[],
  sortKey: SortKey,
  sortDir: SortDir
): ExpenseData[] {
  return [...list].sort((a, b) => {
    let cmp = 0;
    switch (sortKey) {
      case 'date':
        cmp = a.date.localeCompare(b.date);
        break;
      case 'type':
        cmp = EXPENSE_TYPE_LABELS[a.type].localeCompare(
          EXPENSE_TYPE_LABELS[b.type]
        );
        break;
      case 'item':
        cmp = a.item.localeCompare(b.item);
        break;
      case 'amount':
        cmp = a.amount - b.amount;
        break;
      case 'splitType':
        cmp = a.splitType.localeCompare(b.splitType);
        break;
    }
    return sortDir === 'asc' ? cmp : -cmp;
  });
}

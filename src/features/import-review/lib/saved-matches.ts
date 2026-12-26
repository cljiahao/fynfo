import type { ExpenseData, ImportedExpenseInput } from '@/features/expenses';
import { merchantOverlap } from '@/features/merchant-rules';
import { toCents } from '@/lib/money';
import type { DuplicateMatch, StatementCandidate } from '../types';

export type AutoMatch = Extract<DuplicateMatch, { kind: 'auto' }>;
export type SavedFlag = Extract<DuplicateMatch, { kind: 'saved' }>;
export type SavedImportMatch =
  | { outcome: 'auto'; match: AutoMatch }
  | { outcome: 'flag'; match: SavedFlag };

/** A statement row that produced a saveable input; only those can be paired. */
export interface SavedMatchRow {
  key: string;
  row: StatementCandidate;
  input: Pick<ImportedExpenseInput, 'cents' | 'date'>;
  /** Already saved or attempted: it competes for a saved expense but is never matched. */
  claimOnly?: boolean;
}

const DAY_MS = 86_400_000;
export const MATCH_WINDOW_DAYS = 3;
// A capture that posted late is still worth a look, never an automatic skip.
export const CAPTURE_FLAG_WINDOW_DAYS = 7;
export const OVERLAP_THRESHOLD = 0.5;
const AMBIGUOUS_AMOUNT_ISSUE = 'Multiple amount columns are ambiguous';
// Captures in the last days of a period often post on the next statement.
const NOT_POSTED_DAYS = 2;

function calendarDay(date: string): number | null {
  const time = Date.parse(date.slice(0, 10));
  return Number.isNaN(time) ? null : time;
}

export function shiftDate(date: string, days: number): string {
  const time = calendarDay(date);
  return time === null
    ? date
    : new Date(time + days * DAY_MS).toISOString().slice(0, 10);
}

function rowEligible({ row, input }: SavedMatchRow): boolean {
  return (
    row.classification !== 'refund' &&
    !row.sourceCredit &&
    !row.isSummary &&
    !row.issues.some((issue) => issue.startsWith(AMBIGUOUS_AMOUNT_ISSUE)) &&
    calendarDay(input.date) !== null
  );
}

function savedEligible(expense: ExpenseData): boolean {
  return (
    (expense.kind ?? 'expense') !== 'refund' &&
    expense.amount > 0 &&
    calendarDay(expense.date) !== null
  );
}

interface Edge {
  entry: SavedMatchRow;
  order: number;
  saved: ExpenseData;
  gap: number;
}

function autoMatch(saved: ExpenseData): AutoMatch {
  return {
    kind: 'auto',
    expenseId: saved.id,
    date: saved.date.slice(0, 10),
    item: saved.item,
    amount: saved.amount,
    captured: !!saved.capture,
  };
}

function flagged(
  saved: ExpenseData,
  flag: SavedFlag['flag'],
  defaultSkip = false
): SavedImportMatch {
  return {
    outcome: 'flag',
    match: {
      kind: 'saved',
      expenseId: saved.id,
      date: saved.date.slice(0, 10),
      item: saved.item,
      amount: saved.amount,
      flag,
      defaultSkip,
    },
  };
}

/**
 * Pairs statement debits with saved expenses (captured, quick-add or manual)
 * of the same exact SGD cents, nearest date first, each saved expense used
 * once. A captured tap is skipped only when it is the single SGD candidate
 * within the window, because Wallet and statements word merchants differently.
 * Quick-add and manual rows may skip on a single candidate or on merchant
 * overlap; anything unsure is flagged for review instead of skipped.
 */
export function matchSavedExpenses(
  rows: readonly SavedMatchRow[],
  saved: readonly ExpenseData[]
): Map<string, SavedImportMatch> {
  const results = new Map<string, SavedImportMatch>();
  const candidates = saved.filter(savedEligible);
  const edges: Edge[] = [];
  rows.filter(rowEligible).forEach((entry, order) => {
    const rowDay = calendarDay(entry.input.date) as number;
    for (const expense of candidates) {
      const gap = Math.abs(rowDay - (calendarDay(expense.date) as number));
      const limit = expense.capture
        ? CAPTURE_FLAG_WINDOW_DAYS
        : MATCH_WINDOW_DAYS;
      if (
        entry.input.cents === toCents(expense.amount) &&
        gap <= limit * DAY_MS
      )
        edges.push({ entry, order, saved: expense, gap });
    }
  });
  // Rows already saved or attempted claim their expense first at equal gaps,
  // so an unattempted twin cannot take the one just imported. Array.sort is
  // stable, so statement order breaks the remaining ties.
  edges.sort(
    (a, b) =>
      a.gap - b.gap ||
      Number(!!b.entry.claimOnly) - Number(!!a.entry.claimOnly) ||
      a.order - b.order
  );

  const rowsDone = new Set<string>();
  const savedUsed = new Set<string>();
  const contested = new Set<string>();
  for (const edge of edges) {
    const { entry, saved: expense, gap } = edge;
    if (rowsDone.has(entry.key) || savedUsed.has(expense.id)) continue;
    if (entry.claimOnly) {
      rowsDone.add(entry.key);
      savedUsed.add(expense.id);
      continue;
    }
    const rivals = edges.filter(
      (other) =>
        other !== edge &&
        other.gap === gap &&
        !rowsDone.has(other.entry.key) &&
        !savedUsed.has(other.saved.id) &&
        (other.entry.key === entry.key || other.saved.id === expense.id)
    );
    const tied = rivals.length > 0 || contested.has(expense.id);
    const near = gap <= MATCH_WINDOW_DAYS * DAY_MS;
    const overlap = merchantOverlap(entry.row.description, expense.item);
    const classificationDiffers =
      (expense.kind ?? 'expense') !== entry.row.classification;
    let result: SavedImportMatch;
    if (expense.capture) {
      const sure = near && expense.capture.sgd && !tied;
      result =
        sure && !classificationDiffers
          ? { outcome: 'auto', match: autoMatch(expense) }
          : flagged(expense, 'check');
    } else if (classificationDiffers) {
      result = flagged(expense, 'possible', false);
    } else if (!tied || overlap >= OVERLAP_THRESHOLD) {
      result = { outcome: 'auto', match: autoMatch(expense) };
    } else {
      result = flagged(expense, 'possible', true);
    }
    rowsDone.add(entry.key);
    // A flagged tie leaves the saved expense free so each tied row is flagged.
    if (result.outcome === 'auto' || !tied) savedUsed.add(expense.id);
    else contested.add(expense.id);
    results.set(entry.key, result);
  }
  return results;
}

export interface UnmatchedCaptures {
  unmatched: ExpenseData[];
  maybeNotPosted: ExpenseData[];
}

/** Captures inside the statement period that no matched row consumed. */
export function unmatchedCaptures(
  captures: readonly ExpenseData[],
  consumedIds: ReadonlySet<string>,
  period: { from: string; to: string }
): UnmatchedCaptures {
  const result: UnmatchedCaptures = { unmatched: [], maybeNotPosted: [] };
  const notPostedFrom = shiftDate(period.to, -(NOT_POSTED_DAYS - 1));
  for (const capture of captures) {
    const day = capture.date.slice(0, 10);
    if (
      !capture.capture ||
      consumedIds.has(capture.id) ||
      day < period.from ||
      day > period.to
    )
      continue;
    (day >= notPostedFrom ? result.maybeNotPosted : result.unmatched).push(
      capture
    );
  }
  return result;
}

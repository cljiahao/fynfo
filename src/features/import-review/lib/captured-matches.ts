import type {
  CardMapEntry,
  ExpenseData,
  ImportedExpenseInput,
} from '@/features/expenses';
import type { DuplicateMatch, StatementCandidate } from '../types';

export type CapturedMatch = Extract<DuplicateMatch, { kind: 'captured' }>;

/** A statement row that produced a saveable input; only those can be paired. */
export interface CapturedMatchRow {
  key: string;
  row: StatementCandidate;
  input: Pick<ImportedExpenseInput, 'bank' | 'cents' | 'date'>;
  /** Already saved or attempted: it competes for a capture but is never matched. */
  claimOnly?: boolean;
}

const DAY_MS = 86_400_000;
const CAPTURE_BANKS: readonly string[] = ['dbs', 'citibank', 'hsbc'];
const AMBIGUOUS_AMOUNT_ISSUE = 'Multiple amount columns are ambiguous';
const WINDOW_DAYS = 1;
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

function walletKey(value: string): string {
  return value.trim().toLowerCase();
}

function walletCardsFor(
  cardMap: readonly CardMapEntry[],
  cardLabel: string,
  bank?: string
): Set<string> {
  return new Set(
    cardMap
      .filter(
        (entry) =>
          entry.cardLabel === cardLabel && (!bank || entry.bank === bank)
      )
      .map((entry) => walletKey(entry.walletCard))
  );
}

function rowEligible({ row, input }: CapturedMatchRow): boolean {
  return (
    CAPTURE_BANKS.includes(input.bank) &&
    row.classification === 'expense' &&
    !row.sourceCredit &&
    !row.isSummary &&
    !row.issues.some((issue) => issue.startsWith(AMBIGUOUS_AMOUNT_ISSUE)) &&
    calendarDay(input.date) !== null
  );
}

function captureCents(expense: ExpenseData): number {
  return Math.round(expense.amount * 100);
}

function captureEligible(expense: ExpenseData, wallets: Set<string>): boolean {
  return (
    !!expense.capture &&
    expense.capture.sgd &&
    wallets.has(walletKey(expense.capture.card)) &&
    expense.amount > 0 &&
    calendarDay(expense.date) !== null
  );
}

function sameSavedExpense(match: DuplicateMatch, capture: ExpenseData) {
  return (
    match.kind === 'saved' &&
    match.date === capture.date.slice(0, 10) &&
    match.item === capture.item &&
    match.amount === capture.amount
  );
}

/**
 * Pairs statement rows with Apple Pay captures that are certain duplicates:
 * same mapped card, same SGD cents, dates one day apart at most, and a unique
 * 1:1 pairing. Merchant text is never compared because Wallet and statements
 * word it differently. `existing` holds rows the older duplicate tiers already
 * flagged; those stay in review unless that match is the capture itself.
 */
export function capturedImportMatches(
  rows: readonly CapturedMatchRow[],
  captures: readonly ExpenseData[],
  cardLabel: string | null,
  cardMap: readonly CardMapEntry[],
  existing: ReadonlyMap<string, DuplicateMatch> = new Map()
): Map<string, CapturedMatch> {
  const matches = new Map<string, CapturedMatch>();
  if (!cardLabel) return matches;
  const eligibleRows = rows.filter(rowEligible);
  const walletsByBank = new Map<string, Set<string>>();
  const walletsFor = (bank: string) => {
    let wallets = walletsByBank.get(bank);
    if (!wallets) {
      wallets = walletCardsFor(cardMap, cardLabel, bank);
      walletsByBank.set(bank, wallets);
    }
    return wallets;
  };

  const candidates = new Map<string, ExpenseData[]>();
  const claims = new Map<string, string[]>();
  for (const entry of eligibleRows) {
    const rowDay = calendarDay(entry.input.date) as number;
    const wallets = walletsFor(entry.input.bank);
    for (const capture of captures) {
      const gap = Math.abs(rowDay - (calendarDay(capture.date) as number));
      if (
        !captureEligible(capture, wallets) ||
        entry.input.cents !== captureCents(capture) ||
        gap > WINDOW_DAYS * DAY_MS
      )
        continue;
      candidates.set(entry.key, [
        ...(candidates.get(entry.key) ?? []),
        capture,
      ]);
      claims.set(capture.id, [...(claims.get(capture.id) ?? []), entry.key]);
    }
  }

  for (const entry of eligibleRows) {
    const options = candidates.get(entry.key) ?? [];
    const capture = options[0];
    if (entry.claimOnly) continue;
    if (options.length !== 1 || claims.get(capture.id)?.length !== 1) continue;
    const prior = existing.get(entry.key);
    if (prior && !sameSavedExpense(prior, capture)) continue;
    matches.set(entry.key, {
      kind: 'captured',
      expenseId: capture.id,
      date: capture.date.slice(0, 10),
      item: capture.item,
      amount: capture.amount,
    });
  }
  return matches;
}

export interface UnmatchedCaptures {
  unmatched: ExpenseData[];
  maybeNotPosted: ExpenseData[];
}

/** Captures inside the statement period that no auto-matched row consumed. */
export function unmatchedCaptures(
  captures: readonly ExpenseData[],
  consumedIds: ReadonlySet<string>,
  cardLabel: string | null,
  cardMap: readonly CardMapEntry[],
  period: { from: string; to: string }
): UnmatchedCaptures {
  const result: UnmatchedCaptures = { unmatched: [], maybeNotPosted: [] };
  if (!cardLabel) return result;
  const wallets = walletCardsFor(cardMap, cardLabel);
  const notPostedFrom = shiftDate(period.to, -(NOT_POSTED_DAYS - 1));
  for (const capture of captures) {
    const day = capture.date.slice(0, 10);
    if (
      !capture.capture ||
      !wallets.has(walletKey(capture.capture.card)) ||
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

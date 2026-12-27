import { normalizeMerchant } from '@/lib/merchant-name';
import { toCents } from '@/lib/money';
import type { ExpenseData, ExpenseType } from '../types';

export type CaptureHeldReason =
  | 'needs-amount'
  | 'possible-duplicate'
  | 'unreadable';

/** A tap waiting on the owner. Fields are absent when the entry cannot be read. */
export interface CaptureHeldEntry {
  id: string;
  reason: CaptureHeldReason;
  tap?: {
    merchant: string;
    amountCents: number;
    currency: string;
    at: string;
  };
}

/** A tap the inbox just saved as an expense; `amountCents` is SGD. */
export interface CaptureFiledEntry {
  id: string;
  merchant: string;
  amountCents: number;
  date: string;
  category: ExpenseType;
}

const RECAPTURE_WINDOW_MS = 10 * 60_000;
const DAY_MS = 86_400_000;
/** Same window as statement matching's flag for late-posted captures. */
const SAVED_WINDOW_DAYS = 7;

const calendarDay = (date: string) => Date.parse(date.slice(0, 10));

/**
 * The duplicate rules that need history. A captured expense is compared by time and merchant;
 * anything else (statement, quick-add, manual) only by amount and calendar day.
 */
export function isPossibleDuplicate(
  tap: { id: string; amountCents: number; merchant: string; at: string },
  history: readonly ExpenseData[]
): boolean {
  const merchant = normalizeMerchant(tap.merchant);
  return history.some((expense) => {
    if (expense.id === tap.id) return true;
    if ((expense.kind ?? 'expense') === 'refund') return false;
    if (toCents(expense.amount) !== tap.amountCents) return false;
    if (expense.capture) {
      return (
        normalizeMerchant(expense.item) === merchant &&
        Math.abs(Date.parse(expense.capture.at) - Date.parse(tap.at)) <=
          RECAPTURE_WINDOW_MS
      );
    }
    return (
      Math.abs(calendarDay(expense.date) - calendarDay(tap.at)) <=
      SAVED_WINDOW_DAYS * DAY_MS
    );
  });
}

/** Expenses from a tap in the last week, or named in `alsoIds`, newest tap first. */
export function recentCaptures(
  expenses: readonly ExpenseData[],
  now: number,
  alsoIds: readonly string[] = []
): ExpenseData[] {
  const since = now - SAVED_WINDOW_DAYS * DAY_MS;
  return expenses
    .flatMap((expense) => {
      const at = expense.capture ? Date.parse(expense.capture.at) : NaN;
      if (Number.isNaN(at)) return [];
      return at >= since || alsoIds.includes(expense.id)
        ? [{ expense, at }]
        : [];
    })
    .sort((a, b) => b.at - a.at)
    .map(({ expense }) => expense);
}

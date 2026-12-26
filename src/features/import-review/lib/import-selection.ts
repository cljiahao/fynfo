import {
  importedExpenseSchema,
  type ImportedExpenseInput,
} from '@/features/expenses';
import { amountFromText } from '@/lib/amount-text';
import { normalizeMerchant } from '@/lib/merchant-name';
import { toCents } from '@/lib/money';
import { STATEMENT_DUPLICATE_ISSUE } from '../constants';
import type {
  StatementBank,
  StatementCandidate,
  StatementPeriod,
} from '../types';
import { getStatementReview } from './statement-parser';

const CREDIT_NOTE = 'Source: credit';

function importNote(row: StatementCandidate): string | undefined {
  const note = row.note?.trim() ?? '';
  if (!row.sourceCredit || note.includes(CREDIT_NOTE)) return note || undefined;
  return note ? `${note} (${CREDIT_NOTE})` : CREDIT_NOTE;
}

export function createImportInput(
  row: StatementCandidate,
  bank: StatementBank,
  period: StatementPeriod,
  id: string
): ImportedExpenseInput | null {
  const review = getStatementReview(
    {
      ...row,
      issues: row.issues.filter((issue) => issue !== STATEMENT_DUPLICATE_ISSUE),
    },
    period
  );
  if (review.status !== 'candidate') return null;
  const parsed = importedExpenseSchema.safeParse({
    id,
    date: row.date,
    type: row.category,
    description: row.description,
    cents: toCents(amountFromText(row.amount)),
    note: importNote(row),
    splits:
      row.classification === 'expense' && row.splits?.length
        ? row.splits
        : undefined,
    bank,
    period,
    // Confidence is review-only metadata; the save schema accepts no extra keys.
    source: row.source.map(({ page, line, text }) => ({ page, line, text })),
    suggestedClassification: row.suggestedClassification,
    classification: row.classification,
  });
  return parsed.success ? parsed.data : null;
}

function samePurchase(
  a: { date: string; cents: number; description: string },
  b: { date: string; cents: number; description: string }
): boolean {
  return (
    a.date.slice(0, 10) === b.date.slice(0, 10) &&
    a.cents === b.cents &&
    normalizeMerchant(a.description) === normalizeMerchant(b.description)
  );
}

/** Pairs each entry with the first other entry for the same purchase. */
export function statementImportMatches(
  entries: Array<{ key: string; input: ImportedExpenseInput }>
): Map<string, string> {
  const partners = new Map<string, string>();
  for (const entry of entries) {
    const other = entries.find(
      (candidate) =>
        candidate.key !== entry.key &&
        candidate.input.classification === entry.input.classification &&
        samePurchase(entry.input, candidate.input)
    );
    if (other) partners.set(entry.key, other.key);
  }
  return partners;
}

const PAIR_WINDOW_DAYS = 3;
const DAY_MS = 86_400_000;

function pairCents(row: StatementCandidate): number | null {
  const value = amountFromText(row.amount);
  return row.amount && Number.isFinite(value) ? toCents(value) : null;
}

/** Flags a debit and a credit of equal amount within a few days of each other
 * as a probable own-account transfer. It is a hint only: nothing is
 * reclassified, and rows never pair across statements. A refund-kind row is
 * skipped because a refund of a recent purchase has the same shape. */
export function transferPairHints(
  rows: StatementCandidate[]
): Map<string, string> {
  const hints = new Map<string, string>();
  const eligible = rows.filter(
    (row) =>
      !row.isSummary &&
      row.classification !== 'refund' &&
      pairCents(row) !== null &&
      calendarDay(row.date) !== null
  );
  const pairs: { a: StatementCandidate; b: StatementCandidate; gap: number }[] =
    [];
  eligible.forEach((a, index) => {
    for (const b of eligible.slice(index + 1)) {
      const gap = Math.abs(
        (calendarDay(a.date) as number) - (calendarDay(b.date) as number)
      );
      if (
        Boolean(a.sourceCredit) !== Boolean(b.sourceCredit) &&
        pairCents(a) === pairCents(b) &&
        gap <= PAIR_WINDOW_DAYS * DAY_MS
      )
        pairs.push({ a, b, gap });
    }
  });
  // Stable sort keeps list order as the tie-break between equal gaps.
  pairs.sort((x, y) => x.gap - y.gap);
  for (const { a, b } of pairs) {
    if (hints.has(a.id) || hints.has(b.id)) continue;
    hints.set(a.id, b.id);
    hints.set(b.id, a.id);
  }
  return hints;
}

function calendarDay(date: string): number | null {
  const time = Date.parse(date.slice(0, 10));
  return Number.isNaN(time) ? null : time;
}

export function withoutRemoved<T extends { id: string }>(
  rows: T[],
  removed: ReadonlySet<string>
): T[] {
  return removed.size === 0 ? rows : rows.filter((row) => !removed.has(row.id));
}

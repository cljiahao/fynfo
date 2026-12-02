import {
  importedExpenseSchema,
  type ExpenseData,
  type ImportedExpenseInput,
} from '@/features/expenses';
import type {
  DuplicateMatch,
  StatementBank,
  StatementCandidate,
  StatementPeriod,
} from '../types';
import { getStatementReview } from './statement-parser';

const DUPLICATE_ISSUE = 'Possible duplicate: compare the source rows.';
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
    { ...row, issues: row.issues.filter((issue) => issue !== DUPLICATE_ISSUE) },
    period
  );
  if (review.status !== 'candidate') return null;
  const parsed = importedExpenseSchema.safeParse({
    id,
    date: row.date,
    type: row.category,
    description: row.description,
    cents: Math.round(Number(row.amount.replaceAll(',', '')) * 100),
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
  const normalize = (value: string) =>
    value.trim().replace(/\s+/g, ' ').toLowerCase();
  return (
    a.date.slice(0, 10) === b.date.slice(0, 10) &&
    a.cents === b.cents &&
    normalize(a.description) === normalize(b.description)
  );
}

export function savedImportMatches(
  inputs: ImportedExpenseInput[],
  saved: ExpenseData[]
): Map<string, Extract<DuplicateMatch, { kind: 'saved' }>> {
  const matches = new Map<string, Extract<DuplicateMatch, { kind: 'saved' }>>();
  for (const input of inputs) {
    const other = saved.find(
      (record) =>
        (record.kind ?? 'expense') === input.classification &&
        samePurchase(input, {
          date: record.date,
          cents: Math.round(record.amount * 100),
          description: record.item,
        })
    );
    if (other)
      matches.set(input.id, {
        kind: 'saved',
        date: other.date.slice(0, 10),
        item: other.item,
        amount: other.amount,
      });
  }
  return matches;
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
  const value = Number(row.amount.replaceAll(',', ''));
  return row.amount && Number.isFinite(value) ? Math.round(value * 100) : null;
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

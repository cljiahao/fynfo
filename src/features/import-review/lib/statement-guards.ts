import { amountFromText } from '@/lib/amount-text';
import { toCents } from '@/lib/money';
import { OCR_CONFIDENCE_THRESHOLD } from '../constants';
import type { StatementCandidate, StatementTotalBlock } from '../types';

/** Whether an OCR row is too uncertain to import without a manual check. Text
 * rows carry no confidence and are never flagged. */
export function isLowConfidenceRow(
  row: Pick<StatementCandidate, 'confidence'>
): boolean {
  return (
    row.confidence !== undefined && row.confidence < OCR_CONFIDENCE_THRESHOLD
  );
}

export type StatementReconciliation = {
  /** Read by OCR, which can misread a digit. */
  scanned: boolean;
  /** Rows covered by a total block that adds up and by none that differs. */
  matchedRowIds: ReadonlySet<string>;
} & (
  | { status: 'unchecked' }
  | { status: 'matched' }
  | {
      status: 'mismatch';
      mismatches: {
        totalCents: number;
        parsedCents: number;
        differenceCents: number;
        targetRowId: string;
      }[];
    }
);

/** A text row needs no check; a scanned row must be read confidently and be
 * covered by a total that adds up. */
export function isScanVerified(
  row: Pick<StatementCandidate, 'id' | 'confidence'>,
  reconciliation: Pick<StatementReconciliation, 'matchedRowIds'>
): boolean {
  if (row.confidence === undefined) return true;
  return !isLowConfidenceRow(row) && reconciliation.matchedRowIds.has(row.id);
}

/** A total that differs means some line is wrong or missing, and there is no
 * telling which. */
export function allowsAutomaticTicks(
  reconciliation: Pick<StatementReconciliation, 'status'>
): boolean {
  return reconciliation.status !== 'mismatch';
}

function amountCents(amount: string): number {
  return amount ? toCents(amountFromText(amount)) : 0;
}

const SOURCE_CREDIT = /(\d[\d,]*\.\d{2})\s*CR\b/gi;

/** Signed contribution to the statement total. A credit's amount is blanked
 * for review, so its sign and size come from the source text; an unreadable
 * debit stays zero and surfaces as a mismatch. Summary rows are not part of
 * any total. */
export function rowCents(row: StatementCandidate): number {
  if (row.isSummary) return 0;
  if (row.amount)
    return row.sourceCredit
      ? -amountCents(row.amount)
      : amountCents(row.amount);
  const credit = [
    ...row.source
      .map((line) => line.text)
      .join(' ')
      .matchAll(SOURCE_CREDIT),
  ].at(-1);
  return credit ? -amountCents(credit[1]) : 0;
}

/**
 * Compares parsed amounts with the statement's own totals. Rows without an
 * amount count as zero, so an unreadable row surfaces as a mismatch instead of
 * hiding.
 */
export function reconcileStatement(
  rows: readonly StatementCandidate[],
  blocks: readonly StatementTotalBlock[]
): StatementReconciliation {
  const scanned = rows.some((row) => row.confidence !== undefined);
  const matched = new Set<string>();
  const differing = new Set<string>();
  if (!blocks.length)
    return { status: 'unchecked', scanned, matchedRowIds: matched };
  const byId = new Map(rows.map((row) => [row.id, row]));
  const mismatches = blocks.flatMap((block) => {
    const parsedCents = block.rowIds.reduce((sum, id) => {
      const row = byId.get(id);
      return sum + (row ? rowCents(row) : 0);
    }, 0);
    const agrees = parsedCents === block.totalCents;
    for (const id of block.rowIds) (agrees ? matched : differing).add(id);
    if (agrees) return [];
    const targetRowId =
      block.rowIds.find((id) => {
        const row = byId.get(id);
        return row && !row.isSummary && !row.amount && rowCents(row) === 0;
      }) ?? block.rowIds[0];
    return [
      {
        totalCents: block.totalCents,
        parsedCents,
        differenceCents: parsedCents - block.totalCents,
        targetRowId,
      },
    ];
  });
  for (const id of differing) matched.delete(id);
  return mismatches.length
    ? { status: 'mismatch', mismatches, scanned, matchedRowIds: matched }
    : { status: 'matched', scanned, matchedRowIds: matched };
}

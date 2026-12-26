import { amountFromText } from '@/lib/amount-text';
import { normalizeMerchant } from '@/lib/merchant-name';
import { toCents } from '@/lib/money';
import { z } from 'zod';
import {
  STATEMENT_BANKS,
  STATEMENT_DUPLICATE_ISSUE,
  STATEMENT_LIMITS,
  STATEMENT_MONTHS,
} from '../constants';
import type {
  PositionedStatementText,
  StatementBank,
  StatementCandidate,
  StatementClassification,
  StatementLine,
  StatementLineBox,
  StatementPeriod,
  StatementTotalBlock,
} from '../types';
import { getStatementLayout } from './statement-layouts';
import {
  DATE_PREFIX,
  groupDateRows,
  isDepositAccountHeader,
  MONEY,
} from './statement-layouts/patterns';

/** A statement the importer recognises but deliberately does not read; its
 * message is safe to show to the user. */
export class UnsupportedStatementError extends Error {}

const calendar = z.iso.date();

export function groupPositionedText(items: PositionedStatementText[]) {
  if (items.length > STATEMENT_LIMITS.textItems)
    throw new Error('Statement text limit');
  const ordered = items
    .filter((item) => Number.isFinite(item.x) && Number.isFinite(item.y))
    .sort((left, right) => right.y - left.y || left.x - right.x);
  const lines: { y: number; items: PositionedStatementText[] }[] = [];
  for (const item of ordered) {
    const line = lines.at(-1);
    if (line && Math.abs(line.y - item.y) <= 2) line.items.push(item);
    else lines.push({ y: item.y, items: [item] });
  }
  return lines;
}

export function positionedStatementLines(
  items: PositionedStatementText[],
  page: number
): StatementLine[] {
  return groupPositionedText(items).map((line, index) => {
    const confidences = line.items.flatMap((item) =>
      typeof item.confidence === 'number' ? [item.confidence] : []
    );
    const sorted = line.items.sort((left, right) => left.x - right.x);
    return {
      page,
      line: index + 1,
      text: sorted
        .map((item) => item.text)
        .join(' ')
        .trim(),
      ...(confidences.length
        ? {
            confidence: Math.min(...confidences),
            words: sorted.map((item) => ({
              text: item.text,
              x: item.x,
              ...(typeof item.confidence === 'number'
                ? { confidence: item.confidence }
                : {}),
            })),
          }
        : {}),
    };
  });
}

function minConfidence(source: StatementLine[]): number | undefined {
  const values = source.flatMap((line) =>
    typeof line.confidence === 'number' ? [line.confidence] : []
  );
  return values.length ? Math.min(...values) : undefined;
}

/** Baseline and text height per line, indexed like positionedStatementLines. */
export function positionedStatementLineBoxes(
  items: PositionedStatementText[]
): StatementLineBox[] {
  return groupPositionedText(items).map((line) => ({
    y: line.y,
    height: Math.max(
      0,
      ...line.items.map((item) =>
        Number.isFinite(item.height) ? (item.height as number) : 0
      )
    ),
  }));
}

export function validStatementPeriod(period: StatementPeriod): boolean {
  if (
    !calendar.safeParse(period.from).success ||
    !calendar.safeParse(period.to).success
  )
    return false;
  const span = Date.parse(period.to) - Date.parse(period.from);
  return span >= 0 && span <= 400 * 86400000;
}

const DATE_PREFIX_NO_YEAR =
  /^(\d{1,2})(?:[ /-](\d{1,2})|\s+([A-Za-z]{3,9}))\s+/;

// Four digits after a date are a printed year only when they are a year of the
// period; otherwise they open the description (a store number, say).
function matchDatePrefix(
  text: string,
  period: StatementPeriod
): RegExpMatchArray | null {
  const match = text.match(DATE_PREFIX);
  if (!match?.[4]) return match;
  const periodYears = [period.from.slice(0, 4), period.to.slice(0, 4)];
  return periodYears.includes(match[4])
    ? match
    : text.match(DATE_PREFIX_NO_YEAR);
}

function statementDate(
  match: RegExpMatchArray,
  period: StatementPeriod
): string {
  const day = match[1].padStart(2, '0');
  const monthNumber = match[2]
    ? Number(match[2])
    : STATEMENT_MONTHS.indexOf(
        match[3]?.toLowerCase().slice(0, 3) as (typeof STATEMENT_MONTHS)[number]
      ) + 1;
  const month = String(monthNumber).padStart(2, '0');
  const years = match[4]
    ? [match[4]]
    : [...new Set([period.from.slice(0, 4), period.to.slice(0, 4)])];
  const dates = years
    .map((year) => `${year}-${month}-${day}`)
    .filter(
      (date) =>
        calendar.safeParse(date).success &&
        date >= period.from &&
        date <= period.to
    );
  return dates.length === 1 ? dates[0] : '';
}

function positiveStatementAmount(value: string): boolean {
  return (
    /^(?:\d+|[1-9]\d{0,2}(?:,\d{3})+)\.\d{2}$/.test(value) &&
    amountFromText(value) > 0 &&
    Number.isSafeInteger(toCents(amountFromText(value)))
  );
}

function hasCreditSignal(
  sourceText: string,
  values: RegExpMatchArray[]
): boolean {
  return (
    /\b(?:CR|CREDIT|DIVIDEND)\b/i.test(sourceText) ||
    values.some((value) => /\bCR\b|[-()]/i.test(value[0]))
  );
}

function suggestClassification(
  sourceText: string,
  values: RegExpMatchArray[],
  hasPositiveAmount: boolean
): { kind: StatementClassification; reason: string; blocker?: string } {
  const refund = /\bREFUND\b/i.test(sourceText);
  const transfer = /\bTRANSFER\b/i.test(sourceText);
  const repayment =
    /\b(?:CARD (?:PAYMENT|REPAYMENT)|PAYMENT THANK YOU|PAYMT THRU)\b/i.test(
      sourceText
    );
  const credit = hasCreditSignal(sourceText, values);
  const debit = values.some((value) => /\bDR\b/i.test(value[0]));
  if (
    Number(refund) + Number(transfer) + Number(repayment) > 1 ||
    (credit && debit)
  ) {
    return {
      kind: 'unknown',
      reason: 'The source contains conflicting transaction signals.',
      blocker:
        'Conflicting source signals cannot establish a positive expense.',
    };
  }
  if (refund)
    return {
      kind: 'refund',
      reason: 'The source description explicitly says refund.',
      blocker:
        'A source refund cannot be converted to positive spending by editing this draft.',
    };
  if (/\b(?:REVERSAL|REVERSED)\b/i.test(sourceText))
    return {
      kind: 'unknown',
      reason:
        'A reversal does not identify which transaction or direction was reversed.',
      blocker: 'An unresolved reversal cannot establish a positive expense.',
    };
  const creditBlocker = credit
    ? 'A source credit cannot be converted to positive spending by editing this draft.'
    : undefined;
  if (repayment)
    return {
      kind: 'card_repayment',
      reason: 'The source describes a card payment or payment acknowledgement.',
      blocker: creditBlocker,
    };
  if (transfer)
    return {
      kind: 'transfer',
      reason: 'The source description explicitly says transfer.',
      blocker: creditBlocker,
    };
  if (credit)
    return {
      kind: 'other_credit',
      reason:
        'Credit wording or an amount marked CR, negative or in parentheses does not prove a refund.',
      blocker: creditBlocker,
    };
  if (/\b(?:PAYMENT|REPAYMENT)\b/i.test(sourceText))
    return {
      kind: 'unknown',
      reason:
        'Payment wording alone does not establish a purchase or a card repayment. Choose a classification after checking the source.',
    };
  return hasPositiveAmount
    ? {
        kind: 'expense',
        reason:
          'A positive SGD amount was found without a recognized credit, transfer or repayment signal.',
      }
    : {
        kind: 'unknown',
        reason:
          'The source does not establish a supported positive SGD expense.',
      };
}

const SAVEABLE_KINDS: readonly StatementClassification[] = [
  'expense',
  'refund',
  'transfer',
  'card_repayment',
];
// Blockers that only protect a positive expense; a reviewer who picked a
// non-expense kind has already read the source direction.
const EXPENSE_ONLY_BLOCKERS = [
  'A source refund',
  'A source credit',
  'Conflicting source signals',
  'An unresolved reversal',
];
const REFUND_NEEDS_CREDIT = 'A refund needs a credit in the source.';

/** Source issues survive edits; a classification choice is not new amount or
 * currency evidence. This is local review status, never permission to save. */
export function getStatementReview(
  row: StatementCandidate,
  period: StatementPeriod
): Pick<StatementCandidate, 'status' | 'issues'> {
  if (row.isSummary) return { status: 'excluded', issues: row.issues };
  if (row.classification === 'unknown')
    return { status: 'unresolved', issues: row.issues };
  if (!SAVEABLE_KINDS.includes(row.classification))
    return { status: 'excluded', issues: row.issues };
  const issues =
    row.classification === 'expense'
      ? [...row.issues]
      : row.issues.filter(
          (issue) =>
            !EXPENSE_ONLY_BLOCKERS.some((blocker) => issue.startsWith(blocker))
        );
  if (row.classification === 'refund' && !row.sourceCredit)
    issues.push(REFUND_NEEDS_CREDIT);
  if (
    !calendar.safeParse(row.date).success ||
    row.date < period.from ||
    row.date > period.to
  )
    issues.push('Enter a valid date within the statement period.');
  if (!positiveStatementAmount(row.amount))
    issues.push('Enter a positive SGD amount with exactly two decimal places.');
  if (!row.description.trim()) issues.push('Enter a description.');
  return {
    status: issues.length ? 'unresolved' : 'candidate',
    issues: [...new Set(issues)],
  };
}

function qualifyRow(
  source: StatementLine[],
  period: StatementPeriod,
  billedSgd: boolean,
  uobColumns = false
): StatementCandidate {
  const raw = source.map((line) => line.text).join(' ');
  // In this UOB layout the first date is posting, the second is transaction.
  // Currency/reference continuations remain source evidence, not billed values.
  const transaction = uobColumns ? source[0].text : raw;
  const posting = matchDatePrefix(transaction, period);
  const afterPosting = posting ? transaction.slice(posting[0].length) : '';
  const match = uobColumns ? matchDatePrefix(afterPosting, period) : posting;
  const date = match ? statementDate(match, period) : '';
  const body = match
    ? (uobColumns ? afterPosting : transaction).slice(match[0].length).trim()
    : transaction;
  const values = [...body.matchAll(MONEY)];
  const explicitSgd = values.filter((value) => /SGD|S\$/i.test(value[0]));
  const chosen =
    explicitSgd.length === 1
      ? explicitSgd[0]
      : explicitSgd.length === 0 &&
          billedSgd &&
          values.length === 1 &&
          !/USD|US\$/i.test(values[0][0])
        ? values[0]
        : undefined;
  const amountText = chosen?.[0] ?? '';
  const normalized = amountText
    .trim()
    .replace(/^(SGD|S\$|\$)\s*/i, '')
    .replace(/\s*CR$/i, '')
    .replace(/^[+-]\s*|^\(\s*|\s*\)$/g, '')
    .trim();
  // Only markers tied to the amount count; words in the merchant description
  // (CREDIT CARD FEE) must not flip a debit into a credit.
  const sourceCredit = Boolean(
    (chosen && /\bCR\b|[-()]/i.test(chosen[0])) ||
    (values[0] && /\bCR\b/i.test(body.slice(values[0].index)))
  );
  const amount = positiveStatementAmount(normalized)
    ? normalized.replaceAll(',', '')
    : '';
  const descriptionEnd = values[0]?.index ?? body.length;
  const description = body
    .slice(0, descriptionEnd)
    .replace(/[|]+/g, ' ')
    .trim();
  const isSummary =
    /\b(?:OPENING BALANCE|CLOSING BALANCE|TOTAL BALANCE|AMOUNT DUE|MINIMUM PAYMENT)\b/i.test(
      body
    );
  const suggestion = suggestClassification(
    uobColumns ? raw : body,
    values,
    Boolean(amount)
  );
  const row: StatementCandidate = {
    id: `${source[0].page}:${source[0].line}`,
    source,
    date,
    description,
    originalDescription: description,
    manualMerchant: { description: false, category: false },
    amount,
    category: 'other',
    classification: isSummary ? 'unknown' : suggestion.kind,
    suggestedClassification: isSummary ? 'unknown' : suggestion.kind,
    classificationReason: isSummary
      ? 'Statement summary: not a transaction.'
      : suggestion.reason,
    isSummary,
    status: 'candidate',
    issues: [],
  };
  if (sourceCredit) row.sourceCredit = true;
  if (isSummary) {
    row.amount = '';
    row.issues.push('Statement summary: not a transaction.');
  } else {
    if (suggestion.blocker) {
      row.issues.push(suggestion.blocker);
      // A credit marker on a different column means the chosen amount is not
      // the credited one, so it cannot be offered as the saved value.
      if (
        values.some(
          (value) => value !== chosen && /\bCR\b|[-()]/i.test(value[0])
        )
      )
        row.amount = '';
    }
    if (
      values.length > 1 &&
      values.some((value) => value !== chosen && !/USD|US\$/i.test(value[0]))
    )
      row.issues.push(
        'Multiple amount columns are ambiguous; compare the original statement.'
      );
    if (!date)
      row.issues.push(
        'Date is invalid, ambiguous or outside the supplied period.'
      );
    if (!amount && !suggestion.blocker)
      row.issues.push(
        'A valid positive SGD billed amount is required; no exchange rate is assumed.'
      );
    if (!description) row.issues.push('Description is missing.');
  }
  const confidence = minConfidence(source);
  if (confidence !== undefined) row.confidence = confidence;
  row.status = getStatementReview(row, period).status;
  return row;
}

/** Shared by the manual parse gate and bank auto-detection so the two cannot
 * disagree about what counts as a bank's statement. */
export function matchesStatementIdentity(
  bank: StatementBank,
  text: string
): boolean {
  const identity = STATEMENT_BANKS.find((entry) => entry.value === bank);
  return Boolean(
    identity?.identity.test(text) &&
    !('exclude' in identity && identity.exclude.test(text))
  );
}

/** Conservative text-layout review; no row is saved and unsupported layouts fail
 * visibly. Only the declared synthetic date/description/billed-SGD variants are
 * qualified by fixtures; bank selection alone never establishes layout support. */
export function parseStatementLines(
  lines: StatementLine[],
  bank: StatementBank,
  period: StatementPeriod
): StatementCandidate[] {
  if (!validStatementPeriod(period))
    throw new Error('Enter a valid statement period of at most 400 days.');
  if (
    lines.reduce((sum, line) => sum + line.text.length, 0) >
    STATEMENT_LIMITS.characters
  )
    throw new Error('Statement text limit');
  const text = lines.map((line) => line.text).join('\n');
  if (!matchesStatementIdentity(bank, text))
    throw new Error(
      'The selected bank could not be identified in this text PDF.'
    );
  const billedSgd =
    /(?:SGD|S\$)\s*(?:BILLED|AMOUNT)|(?:BILLED|AMOUNT)\s*(?:SGD|S\$)|SGD\s+BILLED/i.test(
      text
    );
  const layout = getStatementLayout(bank);
  const claimedPages = layout?.detect(lines) ?? new Set<number>();
  // Without a claimed page the generic date-row fallback would read deposit
  // and withdrawal lines as card expenses.
  if (
    bank === 'dbs' &&
    claimedPages.size === 0 &&
    (getStatementLayout('dbs-app')?.detect(lines).size ?? 0) > 0
  )
    throw new UnsupportedStatementError(
      'This is a DBS/POSB app transaction history. Choose "DBS/POSB app history" as the bank.'
    );
  if (
    bank === 'dbs' &&
    claimedPages.size === 0 &&
    lines.some((line) => isDepositAccountHeader(line.text))
  )
    throw new UnsupportedStatementError(
      'Savings account statements are not supported yet. Import a card statement.'
    );
  const unclaimed = lines.filter((line) => !claimedPages.has(line.page));
  const order = new Map(lines.map((line, index) => [line, index]));
  const groups = [
    ...(layout?.groupRows(lines, claimedPages) ?? []),
    ...groupDateRows(unclaimed),
  ].sort(
    (left, right) =>
      (order.get(left[0]) as number) - (order.get(right[0]) as number)
  );
  const rows = groups.map((source) => {
    const claimed = claimedPages.has(source[0].page);
    return qualifyRow(
      source,
      period,
      (claimedPages.size === 0 && billedSgd) ||
        (claimed && Boolean(layout?.columns.billedSgd)),
      claimed && Boolean(layout?.columns.twoDate)
    );
  });
  if (!rows.length)
    throw new Error(
      'No supported transaction rows were found. Image-only and other layouts require manual review.'
    );
  const seen = new Map<string, StatementCandidate>();
  for (const row of rows) {
    if (row.isSummary || !row.date || !positiveStatementAmount(row.amount))
      continue;
    const key = JSON.stringify([
      row.date,
      row.amount,
      normalizeMerchant(row.description),
    ]);
    const duplicate = seen.get(key);
    if (duplicate) {
      for (const entry of [duplicate, row]) {
        if (!entry.issues.includes(STATEMENT_DUPLICATE_ISSUE))
          entry.issues.push(STATEMENT_DUPLICATE_ISSUE);
        entry.status = getStatementReview(entry, period).status;
      }
    } else seen.set(key, row);
  }
  return rows;
}

/** Statement totals exposed by the bank's layout, keyed to row ids. Empty when
 * the layout has no total to check against. */
export function statementTotalBlocks(
  lines: StatementLine[],
  bank: StatementBank
): StatementTotalBlock[] {
  const layout = getStatementLayout(bank);
  if (!layout?.blockTotals) return [];
  return layout
    .blockTotals(lines, layout.detect(lines))
    .map(({ totalCents, rowStarts }) => ({
      totalCents,
      rowIds: rowStarts.map((line) => `${line.page}:${line.line}`),
    }));
}

import type { StatementLine } from '../../types';
import { isoDate, type DetectedStatementPeriod } from '../statement-dates';
import type { StatementLayout } from './types';

// The DBS/POSB logos OCR as junk words ahead of the title, so it is not anchored.
const TITLE = /\bTransaction\s+history\b/i;
// OCR often misreads the "SGD" column token (sGb, seb, sap...). A fuzzy token is
// only trusted directly before the amount and, when word positions exist, inside
// the right-hand amount column, so a merchant word like "SAP 12.00" is not one.
const CURRENCY = '(?:SGD|[S5$][A-Za-z]{2})';
const AMOUNT_COLUMN_MIN_X = 450;
// The weekday is optional so a misread weekday does not lose the day. Only
// filler may sit between the date and the amount, so a merchant row that merely
// mentions a date is never taken for a band.
const BAND = new RegExp(
  String.raw`^(?:[A-Za-z]{2,9}[.,]?\s+)?(\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4})[\s.·…_|:-]*${CURRENCY}\s*([+\-−–]?)\s*(\d[\d,]*\.\d{2})\s*$`,
  'i'
);
const AMOUNT_TAIL = new RegExp(
  String.raw`(?:^|[\s.·…_|:-])${CURRENCY}\s*([+\-−–]?)\s*(\d[\d,]*\.\d{2})\s*$`,
  'i'
);
const COLUMN_TAIL = new RegExp(
  String.raw`^${CURRENCY}\s*[+\-−–]?\s*\d[\d,]*\.\d{2}$`,
  'i'
);
const FILLER_TAIL = /[\s.·…_|:-]+$/;
const PAGE_FOOTER = /^Page\s+\d+\s+of\s+\d+\b/i;

interface Block {
  date: string;
  /** Day total in the card-statement convention (spending positive); undefined
   * when OCR dropped the band's sign. */
  totalCents: number | undefined;
  rows: StatementLine[];
}

function cents(amount: string): number {
  return Math.round(Number(amount.replaceAll(',', '')) * 100);
}

/** True when the line has no word positions, or its trailing currency and
 * amount words sit in the right-hand column. */
function inAmountColumn(line: StatementLine): boolean {
  if (!line.words?.length) return true;
  const right = line.words
    .filter((word) => word.x >= AMOUNT_COLUMN_MIN_X)
    .map((word) => word.text)
    .join(' ')
    .trim();
  return COLUMN_TAIL.test(right);
}

function band(line: StatementLine) {
  const match = BAND.exec(line.text.trim());
  if (
    !match ||
    !inAmountColumn(line) ||
    !isoDate(match[1].replace(/\s+/g, ' '))
  )
    return null;
  return {
    date: match[1].replace(/\s+/g, ' '),
    iso: isoDate(match[1].replace(/\s+/g, ' ')) as string,
    sign: match[2],
    amount: match[3],
  };
}

function isDebit(sign: string): boolean {
  return sign === '-' || sign === '−' || sign === '–';
}

/** Walks claimed pages once. Day-band totals only feed `blocks`; they are never
 * rows. Header lines sit before the first band and are never read. */
function scan(lines: StatementLine[], claimedPages: ReadonlySet<number>) {
  const rows: StatementLine[] = [];
  const blocks: Block[] = [];
  let date: string | undefined;
  let block: Block | undefined;
  let open:
    | { line: StatementLine; description: string; tail: string }
    | undefined;
  const flush = () => {
    if (!open) return;
    const text = `${date} ${open.description}${open.tail}`.trim();
    const row = { ...open.line, text };
    rows.push(row);
    block?.rows.push(row);
    open = undefined;
  };
  for (const line of lines) {
    if (!claimedPages.has(line.page)) continue;
    const text = line.text.trim();
    const parsed = band(line);
    if (parsed) {
      flush();
      date = parsed.date;
      const totalCents = parsed.sign
        ? (isDebit(parsed.sign) ? 1 : -1) * cents(parsed.amount)
        : undefined;
      // A band repeats at the top of a continuation page with the day's full
      // total, so it extends the open block instead of starting a new one.
      if (!(block?.date === date && block.totalCents === totalCents))
        blocks.push((block = { date, totalCents, rows: [] }));
      continue;
    }
    if (!date || !text || PAGE_FOOTER.test(text)) continue;
    const tail = AMOUNT_TAIL.exec(text);
    if (tail && inAmountColumn(line)) {
      flush();
      const description = text
        .slice(0, tail.index)
        .replace(FILLER_TAIL, '')
        .trim();
      // A missing or garbled sign is never guessed as a debit; the row keeps no
      // amount and falls to manual review.
      const amount = tail[2];
      const suffix = isDebit(tail[1])
        ? ` SGD ${amount}`
        : tail[1] === '+'
          ? ` SGD ${amount} CR`
          : '';
      open = { line, description, tail: suffix };
    } else if (open && open.line.page === line.page) {
      open.description = `${open.description} ${text}`;
    }
  }
  flush();
  return { rows, blocks };
}

export const dbsAppLayout: StatementLayout = {
  detect(lines) {
    return lines.some((line) => TITLE.test(line.text.trim())) &&
      lines.some((line) => band(line))
      ? new Set(lines.map((line) => line.page))
      : new Set();
  },
  groupRows(lines, claimedPages) {
    return scan(lines, claimedPages).rows.map((row) => [row]);
  },
  blockTotals(lines, claimedPages) {
    return scan(lines, claimedPages)
      .blocks.filter(
        (block): block is Block & { totalCents: number } =>
          block.totalCents !== undefined
      )
      .map((block) => ({
        totalCents: block.totalCents,
        rowStarts: block.rows,
      }));
  },
  // Band dates are exact evidence for the rows; the header month range is
  // month-granular and "Transactions as of" is the export date.
  period(lines): DetectedStatementPeriod | null {
    const dates = lines
      .map((line) => band(line)?.iso)
      .filter((iso): iso is string => Boolean(iso))
      .sort();
    return dates.length
      ? {
          period: { from: dates[0], to: dates[dates.length - 1] },
          basis: 'printed-period',
        }
      : null;
  },
  columns: { billedSgd: true, twoDate: false },
};

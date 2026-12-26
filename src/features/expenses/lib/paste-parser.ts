import { parseCaptureAmountText, TOKEN_CURRENCIES } from '@/lib/amount-text';
import { fromCents } from '@/lib/money';
import { z } from 'zod';
import {
  EXPENSE_PASTE_CREDIT,
  EXPENSE_PASTE_CURRENCY_CODES,
  EXPENSE_PASTE_CURRENCY_TOKEN,
  EXPENSE_PASTE_ISO_DATE,
  EXPENSE_PASTE_MONEY_CANDIDATE,
  EXPENSE_PASTE_MONTH_ALIASES,
  EXPENSE_PASTE_MONTHS,
  EXPENSE_PASTE_NAMED_DATE,
  EXPENSE_PASTE_NONDECIMAL_MONEY,
  EXPENSE_PASTE_SLASH_DATE,
} from '../constants';
import type { ExpenseType } from '../types';
import { resolveCategory } from './category';

const CALENDAR_DATE = z.iso.date();

function dateParts(s: string): [string, string, string] | null {
  const iso = s.match(EXPENSE_PASTE_ISO_DATE);
  if (iso) return [iso[1], iso[2], iso[3]];
  const slash = s.match(EXPENSE_PASTE_SLASH_DATE);
  if (slash) {
    const [, first, second, digits] = slash;
    const year = digits.length === 2 ? `20${digits}` : digits;
    // Ambiguous dates stay day/month; only an impossible month permits US order.
    return Number(second) > 12 && Number(first) >= 1 && Number(first) <= 12
      ? [year, first, second]
      : [year, second, first];
  }
  const named = s.match(EXPENSE_PASTE_NAMED_DATE);
  if (!named) return null;
  const name = (named[1] ?? named[5]).toLowerCase();
  const month = Object.hasOwn(EXPENSE_PASTE_MONTH_ALIASES, name)
    ? EXPENSE_PASTE_MONTH_ALIASES[name] - 1
    : EXPENSE_PASTE_MONTHS.findIndex(
        (value) => value === name || value.slice(0, 3) === name
      );
  if (month < 0) return null;
  return [named[3] ?? named[6], String(month + 1), named[2] ?? named[4]];
}

export function tryParseDate(s: string): string | null {
  const parts = dateParts(s);
  if (!parts) return null;
  const [year, month, day] = parts;
  const canonical = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  return CALENDAR_DATE.safeParse(canonical).success ? canonical : null;
}
export type PasteIssue =
  | { field: 'date'; code: 'INVALID_DATE' }
  | {
      field: 'amount';
      code: 'INVALID_AMOUNT' | 'UNSUPPORTED_CREDIT' | 'FOREIGN_CURRENCY';
    };

export interface ParsedRow {
  date?: string;
  type?: ExpenseType;
  item?: string;
  info?: string;
  amount?: string;
  issues?: PasteIssue[];
}

/** What is left of a column once its one currency token is taken out. */
function pricedFigure(col: string): string | null {
  const [token, ...others] = col.match(EXPENSE_PASTE_CURRENCY_TOKEN) ?? [];
  if (!token || others.length > 0) return null;
  const key = token
    .replace(/\.$/, '')
    .replace(/[a-z]+/g, (letters) => letters.toUpperCase());
  if (!TOKEN_CURRENCIES.has(key) && !EXPENSE_PASTE_CURRENCY_CODES.includes(key))
    return null;
  const rest = col.replace(token, '').trim();
  return /\d/.test(rest) && EXPENSE_PASTE_MONEY_CANDIDATE.test(rest)
    ? rest
    : null;
}

/** A pasted column may end in `12.` or start at `.5`, which captures refuse. */
function readPastedAmount(col: string) {
  return parseCaptureAmountText(
    col
      .replace(/^(\$?\s*)\.(?=\d)/, (_, sign: string) => `${sign}0.`)
      // Only a lone dot: `31.12.` is a date and must not read as 31.12.
      .replace(/^([^.]*\d)\.(?!\d)([^.]*)$/, '$1$2')
  );
}

// Match spreadsheet columns by content without interpreting arbitrary text as dates.
export function parsePastedRow(text: string): ParsedRow {
  const cols = text
    .trim()
    .split('\t')
    .map((c) => c.trim())
    .filter(Boolean);
  const result: ParsedRow = {};
  const unmatched: string[] = [];
  const issue = (value: PasteIssue) => {
    (result.issues ??= []).push(value);
  };
  for (const col of cols) {
    if (/^(date|type|category|item|brand|info|desc|amount|sgd)$/i.test(col))
      continue;
    if (dateParts(col)) {
      const date = tryParseDate(col);
      if (!date) issue({ field: 'date', code: 'INVALID_DATE' });
      else if (!result.date) result.date = date;
      else unmatched.push(col);
      continue;
    }
    const figure = pricedFigure(col);
    const credit =
      EXPENSE_PASTE_CREDIT.test(col) ||
      [col, figure ?? ''].some(
        (text) => EXPENSE_PASTE_MONEY_CANDIDATE.test(text) && /[-()]/.test(text)
      );
    if (credit) {
      issue({ field: 'amount', code: 'UNSUPPORTED_CREDIT' });
      continue;
    }
    const nonDecimal = EXPENSE_PASTE_NONDECIMAL_MONEY.test(col);
    if (
      figure !== null ||
      EXPENSE_PASTE_MONEY_CANDIDATE.test(col) ||
      col.startsWith('$') ||
      nonDecimal
    ) {
      const amount = nonDecimal ? null : readPastedAmount(col);
      if (!amount) {
        issue({ field: 'amount', code: 'INVALID_AMOUNT' });
      } else if ((amount.currency ?? 'SGD') !== 'SGD') {
        issue({ field: 'amount', code: 'FOREIGN_CURRENCY' });
      } else if (!result.amount) {
        result.amount = String(fromCents(amount.cents));
      } else unmatched.push(col);
      continue;
    }
    if (!result.type) {
      const type = resolveCategory(col);
      if (type) {
        result.type = type;
        continue;
      }
    }
    unmatched.push(col);
  }
  if (unmatched[0]) result.item = unmatched[0];
  if (unmatched[1]) result.info = unmatched[1];
  return result;
}

import { EXPENSE_TYPES, EXPENSE_TYPE_LABELS } from '../constants';
import type { ExpenseType } from '../types';

/** `&`, `/`, `-`, spaces and underscores are one separator; "and" is dropped. */
function wordKey(value: string): string {
  return value
    .toLowerCase()
    .replace(/&/g, ' and ')
    .split(/[\s/_-]+/)
    .filter((token) => token !== '' && token !== 'and')
    .join('_');
}

const letterKey = (value: string) => value.toLowerCase().replace(/[^a-z]/g, '');

const CATEGORY_BY_WORDS = new Map<string, ExpenseType>(
  EXPENSE_TYPES.flatMap((type) => [
    [wordKey(type), type] as const,
    [wordKey(EXPENSE_TYPE_LABELS[type]), type] as const,
  ])
);

/**
 * A category written as a slug or label, with its words run together, or as the
 * start of a label (first in list order). Null when nothing matches.
 */
export function resolveCategory(text: string): ExpenseType | null {
  const value = text.trim();
  const words = CATEGORY_BY_WORDS.get(wordKey(value));
  if (words) return words;
  const letters = letterKey(value);
  const runTogether = EXPENSE_TYPES.find(
    (type) =>
      letterKey(type) === letters ||
      letterKey(EXPENSE_TYPE_LABELS[type]) === letters
  );
  if (runTogether) return runTogether;
  // One letter is too little to name a category.
  if (value.length < 2) return null;
  const prefix = value.toLowerCase();
  return (
    EXPENSE_TYPES.find((type) =>
      EXPENSE_TYPE_LABELS[type].toLowerCase().startsWith(prefix)
    ) ?? null
  );
}

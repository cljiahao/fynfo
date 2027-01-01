import type { ExpenseType } from '@/lib/expense-types';
import { BUILT_IN_MERCHANTS, type BuiltInMerchant } from './built-in-merchants';
import { wordsForPrefix } from './matching';

type Entry = {
  /** The text padded with spaces, so that only whole words can equal it. */
  needle: string;
  atStart: boolean;
  category: ExpenseType;
};

// Starts with beats contains, then the longer text wins.
function compare(a: Entry, b: Entry): number {
  return (
    Number(b.atStart) - Number(a.atStart) || b.needle.length - a.needle.length
  );
}

/** Takes the list as an argument so that ties can be tested with other data. */
export function createBuiltInMatcher(merchants: readonly BuiltInMerchant[]) {
  // Prepared once, best first: statement import asks for hundreds of names.
  const entries = merchants
    .flatMap(({ category, contains = [], nameStart = [] }) => {
      const entry = (atStart: boolean) => (text: string) => ({
        needle: ` ${text} `,
        atStart,
        category,
      });
      return [...contains.map(entry(false)), ...nameStart.map(entry(true))];
    })
    .sort(compare);

  return (name: string): ExpenseType | undefined => {
    const source = ` ${wordsForPrefix(name).join(' ')} `;
    let best: Entry | undefined;
    for (const entry of entries) {
      if (best && compare(best, entry) !== 0) break;
      const found = entry.atStart
        ? source.startsWith(entry.needle)
        : source.includes(entry.needle);
      if (!found) continue;
      if (best && best.category !== entry.category) return undefined;
      best = entry;
    }
    return best?.category;
  };
}

/**
 * Category the built-in list gives a merchant name, if any. Whether the list is
 * switched on is for the caller to decide.
 */
export const builtInCategory = createBuiltInMatcher(BUILT_IN_MERCHANTS);

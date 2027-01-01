import type { ExpenseType } from '@/lib/expense-types';
import { MERCHANT_RULE_LIMITS } from '../constants';
import type { MerchantRule } from '../types';
import { normalizeMerchant, wordsForPrefix } from './matching';
import type { SuggestionExpense } from './suggest-rules';

type Mode = MerchantRule['matchMode'];

type Saved = {
  item: string;
  name: string;
  /** The name's words, each led by a space, so a match starts on a word. */
  spaced: string;
  day: string;
  category: ExpenseType;
};

const cache = new WeakMap<readonly SuggestionExpense[], Saved[]>();

// Splitting is the costly part, so it runs once per list and not per keystroke.
function plainExpenses(expenses: readonly SuggestionExpense[]): Saved[] {
  let saved = cache.get(expenses);
  if (!saved) {
    saved = expenses
      .filter((e) => (e.kind ?? 'expense') === 'expense')
      .map((e) => ({
        item: e.item,
        name: normalizeMerchant(e.item),
        spaced: ` ${wordsForPrefix(e.item).join(' ')}`,
        day: e.date.slice(0, 10),
        category: e.type,
      }))
      .sort((a, b) => b.day.localeCompare(a.day));
    cache.set(expenses, saved);
  }
  return saved;
}

function nameKey(name: string): string {
  return wordsForPrefix(name).join(' ') || normalizeMerchant(name);
}

/** Adds the names that are not a repeat of the same words. */
export function mergeNames(
  names: readonly string[],
  more: readonly string[]
): string[] {
  const merged = [...names];
  const keys = new Set(names.map(nameKey));
  for (const name of more) {
    const key = nameKey(name);
    if (keys.has(key)) continue;
    keys.add(key);
    merged.push(name);
  }
  return merged;
}

/** The same test a Contains or Starts with rule makes, on already split names. */
function catcher(names: readonly string[], mode: Mode) {
  const keys = names
    .map((name) => wordsForPrefix(name).join(' '))
    .filter(Boolean)
    .map((key) => ` ${key}`);
  const anchored = mode === 'name_start' || mode === 'exact';
  return ({ spaced }: Saved) =>
    keys.some((key) =>
      anchored ? spaced.startsWith(key) : spaced.includes(key)
    );
}

export type MatchPreviewResult = {
  matches: number;
  /** Up to three different names, newest first. */
  examples: string[];
  elsewhere: { matches: number; categories: ExpenseType[] };
};

/** What one draft rule catches among saved expenses, which carry no bank. */
export function previewMatches(
  names: readonly string[],
  mode: Mode,
  category: ExpenseType | null,
  expenses: readonly SuggestionExpense[]
): MatchPreviewResult {
  const matched = plainExpenses(expenses).filter(catcher(names, mode));
  const examples = new Map<string, string>();
  for (const e of matched) {
    if (examples.size === 3) break;
    if (!examples.has(e.name)) examples.set(e.name, e.item);
  }
  const elsewhere = category
    ? matched.filter((e) => e.category !== category && e.category !== 'other')
    : [];
  return {
    matches: matched.length,
    examples: [...examples.values()],
    elsewhere: {
      matches: elsewhere.length,
      categories: [...new Set(elsewhere.map((e) => e.category))],
    },
  };
}

/** The saved rules that could take these names instead of a new rule. */
export function addableRules(
  { matchTexts, category }: Pick<MerchantRule, 'matchTexts' | 'category'>,
  rules: readonly MerchantRule[],
  expenses: readonly SuggestionExpense[]
): MerchantRule[] {
  const added = mergeNames(
    [],
    matchTexts.filter((name) => wordsForPrefix(name).length > 0)
  );
  if (added.length === 0) return [];
  // "Other" says nothing about a merchant, so it does not count against a rule.
  const others = plainExpenses(expenses).filter(
    (e) => e.category !== category && e.category !== 'other'
  );
  const clear = {
    name_start: !others.some(catcher(added, 'name_start')),
    contains: !others.some(catcher(added, 'contains')),
  };
  return rules.filter(
    (rule) =>
      rule.enabled &&
      (rule.matchMode === 'name_start' || rule.matchMode === 'contains') &&
      clear[rule.matchMode] &&
      rule.category === category &&
      rule.bank === null &&
      rule.displayName === null &&
      mergeNames(rule.matchTexts, added).length <= MERCHANT_RULE_LIMITS.names
  );
}

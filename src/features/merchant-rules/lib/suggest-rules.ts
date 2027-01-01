import type { ExpenseType } from '@/lib/expense-types';
import { MERCHANT_RULE_LIMITS } from '../constants';
import type { MerchantRule } from '../types';
import { builtInCategory } from './built-in-category';
import {
  matchMerchantRules,
  normalizeMerchant,
  wordsForPrefix,
} from './matching';
import { NOISE_TOKENS } from './merchant-tokens';

export type SuggestionExpense = {
  item: string;
  /** ISO date or timestamp. */
  date: string;
  type: ExpenseType;
  /** Absent means a plain expense. */
  kind?: string;
};

export type RuleSuggestion = {
  text: string;
  category: ExpenseType;
  matches: number;
  examples: string[];
};

const MIN_MATCHES = 3;
const MIN_SPELLINGS = 2;
const MIN_LETTERS = 3;
const MAX_CANDIDATE_WORDS = 3;
const MAX_EXAMPLES = 3;
const MAX_SUGGESTIONS = 3;

// Separate from NOISE_TOKENS, which also drives statement duplicate matching.
const PAYMENT_RAILS: ReadonlySet<string> = new Set([
  'grabpay',
  'paypal',
  'sq',
  'sumup',
  'stripe',
  'fp',
]);

const GENERIC_WORDS: ReadonlySet<string> = new Set(
  (
    'the and a of my new old cafe coffee kopi restaurant bakery kopitiam food ' +
    'foods house shop store mart market super minimart kitchen bar pte ltd co ' +
    'www com'
  ).split(' ')
);

type Saved = {
  item: string;
  name: string;
  words: string[];
  day: string;
  category: ExpenseType;
};

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Finds what a `name_start` rule would catch without testing every expense:
 * the text has to begin the whole name.
 */
function nameStartIndex(saved: readonly Saved[]) {
  const names = saved
    .map(({ words }, at) => ({ joined: words.join(' '), at }))
    .sort((a, b) => compare(a.joined, b.joined));
  /** Keeps the order of `saved`. */
  return (text: string): Saved[] => {
    let low = 0;
    let high = names.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (names[middle].joined < text) low = middle + 1;
      else high = middle;
    }
    const hits: number[] = [];
    for (; low < names.length && names[low].joined.startsWith(text); low++)
      hits.push(names[low].at);
    return hits.sort((a, b) => a - b).map((at) => saved[at]);
  };
}

// Dismissals alone treat words that differ by one final "s" as the same word.
function sameWord(a: string, b: string): boolean {
  return a === b || a === `${b}s` || b === `${a}s`;
}

/** Whether the shorter list of words opens the longer one. */
function leadingRun(a: readonly string[], b: readonly string[]): boolean {
  const length = Math.min(a.length, b.length);
  for (let i = 0; i < length; i++) if (!sameWord(a[i], b[i])) return false;
  return true;
}

// Bucketed by first word, so hundreds of dismissals are not all compared.
function dismissals(texts: readonly string[]) {
  const key = (word: string) => word.replace(/s+$/, '');
  const byFirst = new Map<string, string[][]>();
  for (const text of texts) {
    const words = wordsForPrefix(text);
    if (words.length === 0) continue;
    const bucket = byFirst.get(key(words[0]));
    if (bucket) bucket.push(words);
    else byFirst.set(key(words[0]), [words]);
  }
  const near = (words: readonly string[]) =>
    words.length ? (byFirst.get(key(words[0])) ?? []) : [];
  return {
    /** Either one opens the other, so a broader wording cannot come back. */
    blocks: (words: readonly string[]) =>
      near(words).some((dismissed) => leadingRun(words, dismissed)),
    /** The words start with a whole dismissed text. */
    begins: (words: readonly string[]) =>
      near(words).some(
        (dismissed) =>
          dismissed.length <= words.length && leadingRun(dismissed, words)
      ),
  };
}

/** Where the merchant's own words begin, and how many identify it. */
function findCandidate(words: string[]) {
  const start = words.findIndex(
    (word) =>
      !/^\p{N}+$/u.test(word) &&
      !NOISE_TOKENS.has(word) &&
      !PAYMENT_RAILS.has(word)
  );
  if (start === -1) return null;
  let length = 1;
  const allGeneric = () =>
    words.slice(start, start + length).every((w) => GENERIC_WORDS.has(w));
  while (
    allGeneric() &&
    length < MAX_CANDIDATE_WORDS &&
    start + length < words.length
  )
    length++;
  const text = words.slice(start, start + length).join(' ');
  if (allGeneric() || (text.match(/\p{L}/gu)?.length ?? 0) < MIN_LETTERS)
    return null;
  return { start, length, text };
}

/** The leading words the whole group shares, stopping at a numbered one. */
function sharedText(group: string[][], length: number): string {
  const [first, ...rest] = group;
  let end = length;
  while (
    end < first.length &&
    !/\p{N}/u.test(first[end - 1]) &&
    rest.every((words) => words[end] === first[end]) &&
    first.slice(0, end + 1).join(' ').length <= MERCHANT_RULE_LIMITS.text
  )
    end++;
  return first.slice(0, end).join(' ');
}

// A bank-scoped rule still covers a name, so coverage ignores the bank. Saved
// names repeat, so each is looked up once.
function coverage(rules: readonly MerchantRule[]) {
  const anyBank = rules.map((rule) => ({ ...rule, bank: null }));
  const known = new Map<string, boolean>();
  return (name: string): boolean => {
    let covered = known.get(name);
    if (covered === undefined) {
      covered = matchMerchantRules(name, null, anyBank).status !== 'none';
      known.set(name, covered);
    }
    return covered;
  };
}

/** Saved names repeat, so each is looked up once. */
function builtInCoverage() {
  const known = new Map<string, ExpenseType | undefined>();
  return (name: string): ExpenseType | undefined => {
    if (!known.has(name)) known.set(name, builtInCategory(name));
    return known.get(name);
  };
}

/**
 * `name_start` rules worth offering for merchants whose saved names vary. `today`
 * is a `yyyy-MM-dd` date. With the built-in list on, a merchant it already files
 * the same way is left out.
 */
export function suggestRules(
  expenses: readonly SuggestionExpense[],
  rules: readonly MerchantRule[],
  today: string,
  dismissedTexts: readonly string[] = [],
  builtInMerchants = true
): RuleSuggestion[] {
  const since = `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`;

  // Newest first, so examples and ties do not depend on the input order.
  const saved: Saved[] = expenses
    .filter((e) => (e.kind ?? 'expense') === 'expense' && e.type !== 'other')
    .map((e) => {
      const words = wordsForPrefix(e.item);
      return {
        item: e.item,
        name: normalizeMerchant(e.item),
        words,
        day: e.date.slice(0, 10),
        category: e.type,
      };
    })
    .sort((a, b) => compare(b.day, a.day) || compare(a.item, b.item));

  const dismissed = dismissals(dismissedTexts);
  const groups = new Map<string, { length: number; words: string[][] }>();
  for (const expense of saved) {
    if (expense.day < since) continue;
    const found = findCandidate(expense.words);
    if (!found) continue;
    const words = expense.words.slice(found.start);
    // Left out of the wording only, so a narrower merchant can still surface.
    if (dismissed.begins(expense.words) || dismissed.begins(words)) continue;
    const group = groups.get(found.text) ?? { length: found.length, words: [] };
    group.words.push(words);
    groups.set(found.text, group);
  }

  const enabled = rules.filter((rule) => rule.enabled);
  const broad = coverage(enabled.filter((rule) => rule.matchMode !== 'exact'));
  const exact = coverage(enabled.filter((rule) => rule.matchMode === 'exact'));
  const paused = new Set(
    rules
      .filter((rule) => !rule.enabled)
      .flatMap((rule) => rule.matchTexts)
      .map((text) => wordsForPrefix(text).join(' '))
  );

  const startingWith = nameStartIndex(saved);
  const listed = builtInCoverage();
  const found: (RuleSuggestion & { latest: string; names: Set<string> })[] = [];
  for (const [candidate, group] of groups) {
    const text = sharedText(group.words, group.length);
    if (text.length > MERCHANT_RULE_LIMITS.text) continue;
    if (paused.has(text) || paused.has(candidate)) continue;
    if (dismissed.blocks(text.split(' '))) continue;

    const matched = startingWith(text);
    const names = new Set(matched.map((e) => e.name));
    const counted = matched.filter((e) => e.day >= since && !exact(e.item));
    const spellings = new Map<string, string>();
    for (const e of counted)
      if (!spellings.has(e.name)) spellings.set(e.name, e.item);
    if (counted.length < MIN_MATCHES || spellings.size < MIN_SPELLINGS)
      continue;
    const { category } = matched[0];
    if (matched.some((e) => e.category !== category)) continue;
    if (matched.some((e) => broad(e.item))) continue;
    if (builtInMerchants && matched.every((e) => listed(e.item) === category))
      continue;

    found.push({
      text,
      category,
      matches: counted.length,
      examples: [...spellings.values()].slice(0, MAX_EXAMPLES),
      latest: counted[0].day,
      names,
    });
  }

  found.sort(
    (a, b) =>
      b.matches - a.matches ||
      compare(b.latest, a.latest) ||
      compare(a.text, b.text)
  );
  const taken = new Set<string>();
  const result: RuleSuggestion[] = [];
  for (const { text, category, matches, examples, names } of found) {
    if (result.length === MAX_SUGGESTIONS) break;
    if ([...names].some((name) => taken.has(name))) continue;
    for (const name of names) taken.add(name);
    result.push({ text, category, matches, examples });
  }
  return result;
}

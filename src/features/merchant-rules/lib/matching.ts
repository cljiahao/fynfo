import { normalizeMerchant } from '@/lib/merchant-name';
import { MERCHANT_MATCH_MODES } from '../constants';
import type { MerchantBank, MerchantMatch, MerchantRule } from '../types';

export { normalizeMerchant };

type Mode = MerchantRule['matchMode'];

// Apostrophes vanish (not split) so "McDonald's" reads as "mcdonalds";
// all other punctuation separates words.
export function wordsForPrefix(value: string): string[] {
  return normalizeMerchant(value)
    .replace(/['’‘ʼ]/gu, '')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
}

type Entry = {
  index: number;
  bank: MerchantBank | null;
  /** Length of the compared text, which decides between rules of one type. */
  size: number;
};

type Lookup = { byText: Map<string, Entry[]>; lengths: number[] };

type Prepared = Record<Mode, Lookup>;

const cache = new WeakMap<readonly MerchantRule[], Prepared>();

// Cached against the array: a changed rulebook is always a new array.
function prepare(rules: readonly MerchantRule[]): Prepared {
  const cached = cache.get(rules);
  if (cached) return cached;
  const lookup = (): Lookup => ({ byText: new Map(), lengths: [] });
  const prepared: Prepared = {
    exact: lookup(),
    name_start: lookup(),
    phrase: lookup(),
    contains: lookup(),
  };
  rules.forEach((rule, index) => {
    if (!rule.enabled) return;
    for (const matchText of rule.matchTexts) {
      const pattern = normalizeMerchant(matchText);
      if (!/[\p{L}\p{N}]/u.test(pattern)) continue;
      const key =
        rule.matchMode === 'exact' || rule.matchMode === 'phrase'
          ? pattern
          : wordsForPrefix(pattern).join(' ');
      if (!key) continue;
      const { byText } = prepared[rule.matchMode];
      const entry = { index, bank: rule.bank, size: Array.from(key).length };
      const entries = byText.get(key);
      if (entries) entries.push(entry);
      else byText.set(key, [entry]);
    }
  });
  for (const { byText, lengths } of Object.values(prepared))
    lengths.push(...new Set([...byText.keys()].map((key) => key.length)));
  cache.set(rules, prepared);
  return prepared;
}

/** Offsets in `source` that are not inside a word, on the side being tested. */
function wordBoundaries(source: string) {
  const starts: number[] = [];
  const ends = new Set<number>();
  let offset = 0;
  let previousIsWord = false;
  // Iterating by code point keeps supplementary characters whole.
  for (const character of source) {
    const isWord = /[\p{L}\p{M}\p{N}]/u.test(character);
    if (!previousIsWord) starts.push(offset);
    if (!isWord) ends.add(offset);
    previousIsWord = isWord;
    offset += character.length;
  }
  ends.add(offset);
  return { starts, ends };
}

/** Every stretch of `source` that a rule of this type may equal. */
function candidates(
  mode: Mode,
  source: string,
  lengths: readonly number[]
): string[] {
  if (mode === 'exact') return [source];
  const found: string[] = [];
  if (mode === 'phrase') {
    const { starts, ends } = wordBoundaries(source);
    for (const start of starts)
      for (const length of lengths)
        if (ends.has(start + length))
          found.push(source.slice(start, start + length));
    return found;
  }
  const words = wordsForPrefix(source);
  const from = mode === 'name_start' ? Math.min(words.length, 1) : words.length;
  for (let i = 0; i < from; i++) {
    // The last word of a rule may be unfinished, so any prefix can match.
    const rest = words.slice(i).join(' ');
    for (const length of lengths)
      if (length <= rest.length) found.push(rest.slice(0, length));
  }
  return found;
}

export function matchMerchantRules(
  originalDescription: string,
  bank: MerchantBank | null,
  rules: readonly MerchantRule[]
): MerchantMatch {
  const source = normalizeMerchant(originalDescription);
  const prepared = prepare(rules);
  for (const tier of MERCHANT_MATCH_MODES) {
    const { byText, lengths } = prepared[tier];
    if (!byText.size) continue;
    let longest = 0;
    const winning = new Set<number>();
    for (const candidate of candidates(tier, source, lengths))
      for (const entry of byText.get(candidate) ?? []) {
        if (entry.bank !== null && entry.bank !== bank) continue;
        if (entry.size < longest) continue;
        if (entry.size > longest) winning.clear();
        longest = entry.size;
        winning.add(entry.index);
      }
    if (!winning.size) continue;
    const winners = [...winning].sort((a, b) => a - b).map((i) => rules[i]);
    const first = winners[0];
    if (
      winners.some(
        (rule) =>
          rule.displayName !== first.displayName ||
          rule.category !== first.category
      )
    )
      return { status: 'conflict', tier, rules: winners };
    return {
      status: 'suggestion',
      tier,
      rules: winners,
      suggestion: { displayName: first.displayName, category: first.category },
    };
  }
  return { status: 'none' };
}

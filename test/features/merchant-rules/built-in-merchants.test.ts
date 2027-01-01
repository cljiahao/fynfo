import {
  BUILT_IN_MERCHANTS,
  type BuiltInMerchant,
} from '@/features/merchant-rules/lib/built-in-merchants';
import { wordsForPrefix } from '@/features/merchant-rules/lib/matching';
import { EXPENSE_TYPES } from '@/lib/expense-types';
import { describe, expect, it } from 'vitest';

const textsOf = ({ contains = [], nameStart = [] }: BuiltInMerchant) => [
  ...contains,
  ...nameStart,
];

function problems(merchants: readonly BuiltInMerchant[]): string[] {
  const found: string[] = [];
  const seen = new Map<string, string>();
  for (const merchant of merchants) {
    const { name, category } = merchant;
    if (!EXPENSE_TYPES.includes(category) || String(category) === 'other')
      found.push(`category: ${name}`);
    const texts = textsOf(merchant);
    if (!texts.length) found.push(`no text: ${name}`);
    for (const text of texts) {
      if ((text.match(/[\p{L}\p{N}]/gu)?.length ?? 0) < 3)
        found.push(`short: ${text}`);
      if (wordsForPrefix(text).join(' ') !== text)
        found.push(`not split: ${text}`);
      const earlier = seen.get(text);
      if (earlier !== undefined)
        found.push(
          `${earlier === category ? 'repeated' : 'two categories'}: ${text}`
        );
      seen.set(text, category);
    }
  }
  return found;
}

const good: BuiltInMerchant = {
  name: 'Good',
  category: 'groceries',
  contains: ['good'],
};
const bad = (over: object) => ({ ...good, ...over }) as BuiltInMerchant;

describe('built-in merchant data', () => {
  it('has no bad entry', () => {
    expect(problems(BUILT_IN_MERCHANTS)).toEqual([]);
  });

  it.each([
    ['repeated: good', [good, good]],
    ['repeated: good', [bad({ nameStart: ['good'] })]],
    ['two categories: good', [good, bad({ category: 'travel' })]],
    ['short: h m', [bad({ contains: ['h m'] })]],
    ["not split: mcdonald's", [bad({ contains: ["mcdonald's"] })]],
    ['not split: Good', [bad({ contains: ['Good'] })]],
    ['not split: ez-link', [bad({ nameStart: ['ez-link'] })]],
    ['category: Good', [bad({ category: 'food' })]],
    ['category: Good', [bad({ category: 'other' })]],
    ['no text: Good', [bad({ contains: [] })]],
    ['no text: Good', [bad({ contains: undefined })]],
  ])('reports %s', (problem, merchants) => {
    expect(problems(merchants)).toContain(problem);
  });

  it('names each merchant once', () => {
    const names = BUILT_IN_MERCHANTS.map(({ name }) => name);
    expect(new Set(names).size).toBe(names.length);
  });
});

import { matchMerchantRules } from '@/features/merchant-rules/lib/matching';
import { upgradeRuleV1 } from '@/features/merchant-rules/lib/upgrade-rulebook';
import type {
  MerchantBank,
  MerchantRule,
  MerchantRuleV1,
} from '@/features/merchant-rules/types';
import { normalizeMerchant } from '@/lib/merchant-name';
import { describe, expect, it } from 'vitest';

function rule(
  matchMode: MerchantRule['matchMode'],
  matchTexts: string[],
  over: Partial<MerchantRule> = {}
): MerchantRule {
  return {
    id: crypto.randomUUID(),
    label: matchTexts.join(),
    enabled: true,
    matchMode,
    matchTexts,
    bank: null,
    displayName: matchTexts.join(),
    category: 'groceries',
    ...over,
  };
}
const status = (name: string, ...rules: MerchantRule[]) =>
  matchMerchantRules(name, 'uob', rules).status;
const winner = (name: string, rules: MerchantRule[]) => {
  const match = matchMerchantRules(name, 'uob', rules);
  return match.status === 'suggestion' ? match.rules[0] : match.status;
};

describe('contains and starts with', () => {
  it.each([
    ['Wagyu Steak', true, false],
    ['Steaks', true, true],
    ['Wagyu Steakhouse', true, false],
    ['Steak House', true, true],
    ['Steakhouse 88', true, true],
    ['Steaks Deli', true, true],
    ['Mistake Cafe', false, false],
  ])('%s', (name, contains, startsWith) => {
    expect(status(name, rule('contains', ['steak'])) !== 'none').toBe(contains);
    expect(status(name, rule('name_start', ['steak'])) !== 'none').toBe(
      startsWith
    );
  });
  it('never matches the end of a word', () => {
    expect(status('Columbus', rule('contains', ['bus']))).toBe('none');
    expect(status('Columbus', rule('name_start', ['bus']))).toBe('none');
  });
  it('anchors several words to the start of the name', () => {
    const beef = rule('name_start', ['beef noodles']);
    expect(status('Beef Noodles House', beef)).toBe('suggestion');
    expect(status('Tongue Tip Lanzhou Beef Noodles', beef)).toBe('none');
  });
});

describe('precedence', () => {
  const name = 'steak apparel co';
  it('applies exact, starts with, old phrase, then contains', () => {
    const ordered = [
      rule('exact', [name]),
      rule('name_start', ['steak']),
      rule('phrase', ['steak apparel']),
      rule('contains', ['steak apparel co']),
    ];
    for (let from = 0; from < ordered.length; from++)
      expect(winner(name, ordered.slice(from).reverse())).toBe(ordered[from]);
  });
  it('lets the longer text win within a type and takes its rule whole', () => {
    const short = rule('contains', ['steak']);
    const long = rule('contains', ['steak apparel'], {
      category: null,
      displayName: 'Apparel',
    });
    expect(matchMerchantRules(name, 'uob', [short, long])).toEqual({
      status: 'suggestion',
      tier: 'contains',
      rules: [long],
      suggestion: { displayName: 'Apparel', category: null },
    });
  });
  it('measures a rule by its longest matching name', () => {
    const several = rule('contains', [
      'co',
      'steak apparel co',
      'missing name',
    ]);
    expect(winner(name, [rule('contains', ['steak apparel']), several])).toBe(
      several
    );
  });
  it('ignores names that did not match when measuring', () => {
    const other = rule('contains', ['steak apparel']);
    const several = rule('contains', ['steak', 'a much longer absent name']);
    expect(winner(name, [several, other])).toBe(other);
  });
  it('conflicts when equal lengths disagree, but not when they agree', () => {
    const a = rule('contains', ['steak'], { category: 'groceries' });
    const b = rule('contains', ['appar'], { category: 'shopping' });
    expect(matchMerchantRules(name, 'uob', [a, b])).toMatchObject({
      status: 'conflict',
      rules: [a, b],
    });
    expect(
      status(name, a, {
        ...b,
        displayName: a.displayName,
        category: 'groceries',
      })
    ).toBe('suggestion');
  });
  it('matches on any name, within its bank only', () => {
    const scoped = rule('name_start', ['wagyu', 'steak'], { bank: 'dbs' });
    expect(matchMerchantRules(name, 'dbs', [scoped]).status).toBe('suggestion');
    expect(matchMerchantRules(name, 'uob', [scoped]).status).toBe('none');
    expect(matchMerchantRules(name, null, [scoped]).status).toBe('none');
  });
});

// The version 1 comparison written the obvious way, one rule at a time.
const words = (value: string) =>
  normalizeMerchant(value)
    .replace(/['’‘ʼ]/gu, '')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
const inWord = (value: string | undefined) =>
  value !== undefined && /[\p{L}\p{M}\p{N}]/u.test(value);
function referenceSize(name: string, v1: MerchantRuleV1): number | null {
  const source = normalizeMerchant(name);
  const pattern = normalizeMerchant(v1.matchText);
  if (!/[\p{L}\p{N}]/u.test(pattern)) return null;
  const length = Array.from(pattern).length;
  if (v1.matchMode === 'exact') return source === pattern ? length : null;
  if (v1.matchMode === 'phrase') {
    for (let at = 0; at < source.length; at++)
      if (
        source.startsWith(pattern, at) &&
        !inWord(Array.from(source.slice(0, at)).at(-1)) &&
        !inWord(Array.from(source.slice(at + pattern.length))[0])
      )
        return length;
    return null;
  }
  const want = words(pattern);
  const have = words(source);
  const hit = have.some(
    (_, i) =>
      want.length > 0 &&
      i + want.length <= have.length &&
      want.every((word, j) =>
        j === want.length - 1
          ? have[i + j].startsWith(word)
          : have[i + j] === word
      )
  );
  return hit ? Array.from(want.join(' ')).length : null;
}

describe('agrees with a plain implementation of the version 1 rules', () => {
  const parts = [
    'market',
    'mar',
    'bus',
    'columbus',
    'grab',
    "mcdonald's",
    'McDonald’s',
    'neill',
    "O'Neill",
    'CAFE\u0301',
    'café',
    '市场',
    '超级市场',
    '𐐀',
    'market\u0301',
    '7-eleven',
    'a',
    '2',
    'ＦＯＯ',
  ];
  const joins = [' ', '  ', '-', '.', "'", '*', ' / ', '', '\t', '(', ')'];
  // A fixed seed, so a failure can be run again.
  let seed = 7;
  const pick = <T>(list: readonly T[]) => {
    seed = (seed * 48271) % 2147483647;
    return list[seed % list.length];
  };
  const make = () => {
    let value = pick(parts);
    for (let i = pick([0, 1, 2, 3]); i > 0; i--)
      value += pick(joins) + pick(parts);
    return pick(['', '', ' ', '*', '-']) + value + pick(['', '', ' ', '!']);
  };
  it('over varied names', () => {
    const banks: (MerchantBank | null)[] = [null, 'uob', 'dbs'];
    for (let round = 0; round < 60; round++) {
      const stored: MerchantRuleV1[] = Array.from({ length: 40 }, (_, i) => ({
        id: crypto.randomUUID(),
        label: `Rule ${i}`,
        enabled: pick([true, true, true, false]),
        matchMode: pick(['exact', 'phrase', 'starts'] as const),
        matchText: make(),
        bank: pick(banks),
        displayName: pick(['One', 'Two']),
        category: 'other',
      }));
      const upgraded = stored.map(upgradeRuleV1);
      for (let n = 0; n < 60; n++) {
        const name = pick([make(), pick(stored).matchText]);
        const bank = pick(banks);
        const hits = stored.flatMap((entry, index) => {
          if (!entry.enabled || (entry.bank !== null && entry.bank !== bank))
            return [];
          const size = referenceSize(name, entry);
          return size === null ? [] : [{ index, size, mode: entry.matchMode }];
        });
        const mode = (['exact', 'phrase', 'starts'] as const).find((m) =>
          hits.some((hit) => hit.mode === m)
        );
        const inTier = hits.filter((hit) => hit.mode === mode);
        const longest = Math.max(...inTier.map((hit) => hit.size));
        const expected = inTier
          .filter((hit) => hit.size === longest)
          .map((hit) => upgraded[hit.index].id);
        const match = matchMerchantRules(name, bank, upgraded);
        expect(
          match.status === 'none' ? [] : match.rules.map((r) => r.id),
          JSON.stringify(name)
        ).toEqual(expected);
      }
    }
  });
});

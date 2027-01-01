import {
  addableRules,
  mergeNames,
  previewMatches,
} from '@/features/merchant-rules/lib/addable-rules';
import {
  createBlankRule,
  forEditing,
  isBlankNewRule,
  isUntouchedDraft,
} from '@/features/merchant-rules/lib/blank-rule';
import type { SuggestionExpense } from '@/features/merchant-rules/lib/suggest-rules';
import type { MerchantRule } from '@/features/merchant-rules/types';
import { describe, expect, it } from 'vitest';

function rule(over: Partial<MerchantRule> = {}): MerchantRule {
  return {
    id: crypto.randomUUID(),
    label: 'Steak',
    enabled: true,
    matchMode: 'contains',
    matchTexts: ['steak'],
    bank: null,
    displayName: null,
    category: 'food_drink',
    ...over,
  };
}
const spent = (
  item: string,
  type: SuggestionExpense['type'],
  date = '2027-01-01',
  kind?: string
): SuggestionExpense => ({ item, type, date, kind });

const EXPENSES = [
  spent('Wagyu Steak', 'food_drink', '2026-01-01'),
  spent('Steak House', 'food_drink', '2027-01-01'),
  spent('Steak Apparel', 'shopping', '2026-06-01'),
  spent('Steak Stall', 'other'),
  spent('Steak Refund', 'shopping', '2027-01-01', 'refund'),
  spent('Mistake Cafe', 'shopping'),
];

describe('previewMatches', () => {
  it('counts plain expenses of any date, newest examples first', () => {
    const result = previewMatches(
      ['steak'],
      'contains',
      'food_drink',
      EXPENSES
    );
    expect(result.matches).toBe(4);
    expect(result.examples).toEqual([
      'Steak House',
      'Steak Stall',
      'Steak Apparel',
    ]);
    expect(result.elsewhere).toEqual({
      matches: 1,
      categories: ['shopping'],
    });
  });

  it('anchors Starts with and warns of nothing without a category', () => {
    const result = previewMatches(['steak'], 'name_start', null, EXPENSES);
    expect(result.matches).toBe(3);
    expect(result.elsewhere.matches).toBe(0);
  });
});

describe('addableRules', () => {
  const add = (rules: MerchantRule[], names = ['house']) =>
    addableRules(
      { matchTexts: names, category: 'food_drink' },
      rules,
      EXPENSES
    );

  it('offers enabled all-bank rules of the category with room', () => {
    const fits = rule();
    const starts = rule({ matchMode: 'name_start' });
    const full = Array.from({ length: 20 }, (_, i) => `name ${i}`);
    const holds = rule({ matchTexts: ['House', ...full.slice(1)] });
    expect(
      add([
        fits,
        starts,
        holds,
        rule({ enabled: false }),
        rule({ matchMode: 'exact' }),
        rule({ matchMode: 'phrase' }),
        rule({ category: 'shopping' }),
        rule({ bank: 'uob' }),
        rule({ displayName: 'Steak' }),
        rule({ matchTexts: full }),
      ])
    ).toEqual([fits, starts, holds]);
  });

  it('tests the names under each rule type, ignoring Other and refunds', () => {
    const contains = rule();
    const starts = rule({ matchMode: 'name_start' });
    // "apparel" is a later word of a shopping expense.
    expect(add([contains, starts], ['apparel'])).toEqual([starts]);
    expect(add([contains, starts], ['stall', 'refund'])).toEqual([
      contains,
      starts,
    ]);
    expect(add([contains], [])).toEqual([]);
    expect(add([contains], ['---'])).toEqual([]);
  });
});

it('ignores repeats of the same words', () => {
  expect(mergeNames(["McDonald's"], ['MCDONALDS', 'kopi', 'Kopi '])).toEqual([
    "McDonald's",
    'kopi',
  ]);
});

describe('drafts', () => {
  it('starts as Contains with no names, and typed text counts', () => {
    const blank = createBlankRule();
    expect(blank.matchMode).toBe('contains');
    expect(isBlankNewRule({ ...blank, matchTexts: [] }, [])).toBe(true);
    expect(isBlankNewRule({ ...blank, matchTexts: ['a'] }, [])).toBe(false);
    expect(isBlankNewRule({ ...blank, pendingText: 'a' }, [])).toBe(false);
  });

  it('reads an opened old rule as untouched', () => {
    const exact = rule({ matchMode: 'exact' });
    const phrase = rule({ matchMode: 'phrase' });
    expect(forEditing(exact).matchMode).toBe('name_start');
    expect(forEditing(phrase).matchMode).toBe('contains');
    expect(isUntouchedDraft(forEditing(exact), [exact])).toBe(true);
    expect(
      isUntouchedDraft({ ...forEditing(exact), pendingText: 'x' }, [exact])
    ).toBe(false);
    expect(
      isUntouchedDraft({ ...forEditing(exact), label: 'New' }, [exact])
    ).toBe(false);
  });
});

it('previews and checks 500 rules over 5,000 expenses quickly', () => {
  const words = ['steak', 'kopi', 'noodle', 'market', 'bakery', 'mart'];
  const expenses = Array.from({ length: 5000 }, (_, i) =>
    spent(`${words[i % 6]} stall ${i}`, 'food_drink')
  );
  const rules = Array.from({ length: 500 }, (_, i) =>
    rule({ matchTexts: [`one ${i}`, `two ${i}`, `three ${i}`] })
  );
  // The first call splits the expenses, as opening the form does.
  previewMatches(['stall'], 'contains', 'food_drink', expenses);
  let start = performance.now();
  previewMatches(['stall', 'kopi'], 'contains', 'shopping', expenses);
  const preview = performance.now() - start;
  start = performance.now();
  expect(
    addableRules(
      { matchTexts: ['kopi'], category: 'food_drink' },
      rules,
      expenses
    )
  ).toHaveLength(500);
  const addable = performance.now() - start;
  process.stdout.write(
    `preview ${preview.toFixed(1)} ms, addable ${addable.toFixed(1)} ms\n`
  );
  // The target is 50 ms; the ceiling allows for a loaded machine.
  expect(preview).toBeLessThan(250);
  expect(addable).toBeLessThan(500);
});

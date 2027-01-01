import { matchMerchantRules } from '@/features/merchant-rules/lib/matching';
import {
  suggestRules,
  type SuggestionExpense,
} from '@/features/merchant-rules/lib/suggest-rules';
import type { MerchantRule } from '@/features/merchant-rules/types';
import { describe, expect, it } from 'vitest';

const TODAY = '2026-12-30';

function spend(
  item: string,
  over: Partial<SuggestionExpense> = {}
): SuggestionExpense {
  return { item, date: '2026-12-01', type: 'transport', ...over };
}
const rides = (over: Partial<SuggestionExpense> = {}) =>
  ['GRAB*A-1', 'GRAB*B-2', 'GRAB*C-3'].map((item) => spend(item, over));
const texts = (expenses: SuggestionExpense[], rules: MerchantRule[] = []) =>
  suggestRules(expenses, rules, TODAY).map((s) => s.text);

function rule(over: Partial<MerchantRule>): MerchantRule {
  return {
    id: crypto.randomUUID(),
    label: 'Rule',
    enabled: true,
    matchMode: 'contains',
    matchTexts: ['grab'],
    bank: null,
    displayName: null,
    category: 'transport',
    ...over,
  };
}

describe('suggestRules', () => {
  it('suggests the shared leading words of varying names', () => {
    expect(suggestRules(rides(), [], TODAY)).toEqual([
      {
        text: 'grab',
        category: 'transport',
        matches: 3,
        examples: ['GRAB*A-1', 'GRAB*B-2', 'GRAB*C-3'],
      },
    ]);
    expect(
      texts([
        spend('SHENG SIONG BEDOK'),
        spend('SHENG SIONG YISHUN'),
        spend('SHENG SIONG 12'),
      ])
    ).toEqual(['sheng siong']);
  });

  it('suggests nothing once the rule would also catch another category', () => {
    expect(
      texts([...rides(), spend('GrabFood', { type: 'food_drink' })])
    ).toEqual([]);
  });

  it('does not count a name the text does not begin', () => {
    const expenses = [
      spend('GRAB*A-1'),
      spend('GRAB*B-2'),
      spend('Ride with Grab'),
    ];
    expect(texts(expenses)).toEqual([]);
    expect(
      suggestRules([...expenses, spend('GRAB*C-3')], [], TODAY)[0]
    ).toMatchObject({ text: 'grab', matches: 3 });
  });

  it('gives a prefixed merchant nothing until enough plain names match', () => {
    const prefixed = [
      spend('PAYPAL *ACMEBOOKS 1'),
      spend('NETS 4411 ACMEBOOKS 2'),
      spend('SQ *ACMEBOOKS 3'),
    ];
    const plain = [spend('ACMEBOOKS 4'), spend('ACMEBOOKS 5')];
    expect(texts(prefixed)).toEqual([]);
    expect(texts([...prefixed, ...plain])).toEqual([]);
    expect(
      suggestRules([...prefixed, ...plain, spend('Acmebooks 6')], [], TODAY)[0]
    ).toMatchObject({ text: 'acmebooks', matches: 3 });
  });

  it('counts exactly what its Starts with rule matches', () => {
    const expenses = [
      'GRAB*A-1',
      'Grab Holdings',
      'GrabFood',
      'SQ *GRAB 7',
      'My Grab',
      'The Coffee Bean 1',
      'the coffee bean 2',
      'THE COFFEE BEANERY',
      'Old Chang Kee, Bedok',
      "Old Chang Kee's",
      'OLD CHANG KEE 3',
      'NETS Old Chang Kee',
    ].map((item) => spend(item));
    const found = suggestRules(expenses, [], TODAY);
    expect(found.map((s) => s.text).sort()).toEqual([
      'grab',
      'old chang',
      'the coffee bean',
    ]);
    for (const { text, category, matches } of found) {
      const added = rule({
        matchMode: 'name_start',
        matchTexts: [text],
        category,
      });
      expect(
        expenses.filter(
          (e) => matchMerchantRules(e.item, null, [added]).status !== 'none'
        )
      ).toHaveLength(matches);
    }
  });

  it.each([
    ['two expenses', rides().slice(1)],
    ['one repeated spelling', [1, 2, 3].map(() => spend('GRAB*A-1'))],
    ['refunds', rides({ kind: 'refund' })],
    ['transfers', rides({ kind: 'transfer' })],
    ['card repayments', rides({ kind: 'card_repayment' })],
    ['"Other" only', rides({ type: 'other' })],
    ['old matches only', rides({ date: '2025-12-29' })],
    [
      'an old match in another category',
      [...rides(), spend('GRAB*Z', { date: '2020-01-01', type: 'shopping' })],
    ],
    [
      'only generic words',
      [spend('The Cafe'), spend('THE CAFE 1'), spend('the cafe 2')],
    ],
    ['too few letters', [spend('AB 1'), spend('AB 2'), spend('AB 3')]],
  ])('gives nothing for %s', (_name, expenses) => {
    expect(texts(expenses)).toEqual([]);
  });

  it('counts the first day of the last 12 months', () => {
    expect(texts(rides({ date: '2025-12-30T00:00:00.000Z' }))).toEqual([
      'grab',
    ]);
  });

  it('ignores "Other" expenses rather than letting them block', () => {
    expect(texts([...rides(), spend('GrabFood', { type: 'other' })])).toEqual([
      'grab',
    ]);
  });

  it('keeps generic words until the name is identified', () => {
    expect(
      texts([
        spend('the coffee bean 1'),
        spend('The Coffee Bean 2'),
        spend('THE COFFEE BEAN 3'),
      ])
    ).toEqual(['the coffee bean']);
  });

  it.each(['phrase', 'contains', 'name_start'] as const)(
    'drops a candidate an enabled %s rule of any bank covers',
    (matchMode) => {
      for (const bank of [null, 'uob'] as const) {
        const cover = rule({
          matchMode,
          matchTexts: [
            { phrase: 'b-2', contains: 'b', name_start: 'gra' }[matchMode],
          ],
          bank,
        });
        expect(texts(rides(), [cover])).toEqual([]);
      }
    }
  );

  it('does not count names an exact rule covers', () => {
    const exact = rule({
      matchMode: 'exact',
      matchTexts: ['grab*a-1'],
      bank: 'dbs',
    });
    expect(texts(rides(), [exact])).toEqual([]);
    expect(texts([...rides(), spend('GRAB*D-4')], [exact])).toEqual(['grab']);
  });

  it('keeps what a paused rule holds out until the rule is deleted', () => {
    const paused = rule({ enabled: false, matchTexts: ['GRAB'] });
    expect(texts(rides(), [paused])).toEqual([]);
    expect(texts(rides(), [])).toEqual(['grab']);
  });

  it('gives at most three, without overlaps, in any input order', () => {
    const group = (word: string, count: number) =>
      Array.from({ length: count }, (_, i) => spend(`${word} ${i}x`));
    const expenses = [
      ...group('alpha', 3),
      ...group('bravo', 5),
      ...group('charlie', 3),
      ...group('delta', 4),
      // Outranked only by the limit of three.
      ...group('echo delta', 3),
    ];
    const result = suggestRules(expenses, [], TODAY);
    expect(result.map((s) => [s.text, s.matches])).toEqual([
      ['bravo', 5],
      ['delta', 4],
      ['alpha', 3],
    ]);
    expect(suggestRules([...expenses].reverse(), [], TODAY)).toEqual(result);
  });

  it('still suggests when the rule list is full', () => {
    const full = Array.from({ length: 500 }, (_, i) =>
      rule({ matchTexts: [`stall ${i}`] })
    );
    expect(texts(rides(), full)).toEqual(['grab']);
  });
});

describe('dismissed suggestions', () => {
  const bought = (...items: string[]) => items.map((item) => spend(item));
  const beans = bought('Soya Bean 1', 'Soya Bean 2', 'Soya Bean 3');
  const milk = bought('Soya Milk 1', 'Soya Milk 2', 'Soya Milk 3');
  const after = (dismissed: string[], expenses: SuggestionExpense[]) =>
    suggestRules(expenses, [], TODAY, dismissed).map((s) => s.text);

  it('blocks the broader wording but not a narrower neighbour', () => {
    expect(after([], [...beans, ...milk])).toEqual(['soya']);
    expect(after(['soya bean'], beans)).toEqual([]);
    expect(after(['soya bean'], [...beans, ...bought('Soya Milk')])).toEqual(
      []
    );
    expect(after(['soya bean'], [...beans, ...milk])).toEqual(['soya milk']);
  });

  it('blocks every longer wording of a dismissed text', () => {
    expect(after(['soya'], beans)).toEqual([]);
    expect(after(['soya'], milk)).toEqual([]);
    expect(after(['SOYA'], [...beans, ...milk])).toEqual([]);
  });

  it('still counts the left out expenses in the category check', () => {
    const other = spend('Soya Milk Stall', { type: 'shopping' });
    const expenses = [...milk, other];
    expect(after(['soya milk stall'], expenses)).toEqual([]);
    expect(
      after(['soya milk stall'], [...expenses, spend('Soya Milk 4')])
    ).toEqual([]);
  });

  it.each([
    ['steak', 'Steaks'],
    ['steaks', 'Steak'],
  ])('treats %s and %s as one word', (dismissed, name) => {
    const expenses = bought(`${name} 1`, `${name} 2`, `${name} 3`);
    expect(after([dismissed], expenses)).toEqual([]);
    expect(after([], expenses)).toHaveLength(1);
    // Rule matching itself keeps the final "s".
    const exact = rule({ matchMode: 'name_start', matchTexts: ['steaks'] });
    expect(matchMerchantRules('Steak 1', null, [exact]).status).toBe('none');
  });

  it('compares whole words', () => {
    expect(after(['stea'], bought('Steak 1', 'Steak 2', 'Steak 3'))).toEqual([
      'steak',
    ]);
  });
});

describe('suggestRules and the built-in list', () => {
  const run = (expenses: SuggestionExpense[], builtInMerchants?: boolean) =>
    suggestRules(expenses, [], TODAY, [], builtInMerchants).map((s) => s.text);
  const gojek = ['GOJEK*1', 'GOJEK*2', 'GOJEK*3'].map((item) => spend(item));

  it('leaves out a merchant the list files the same way', () => {
    expect(run(gojek)).toEqual([]);
    expect(run(gojek, false)).toEqual(['gojek']);
  });

  it('keeps one when any name it would catch is unlisted', () => {
    const partly = ['NTUC FP 1', 'NTUC FP 2', 'NTUC Foodfare'].map((item) =>
      spend(item, { type: 'groceries' })
    );
    expect(run(partly.slice(0, 2).concat(partly[0]))).toEqual([]);
    expect(run(partly)).toEqual(['ntuc']);
  });

  it('keeps one the owner files under another category', () => {
    const food = gojek.map((e) => ({ ...e, type: 'food_drink' as const }));
    expect(run(food)).toEqual(['gojek']);
  });
});

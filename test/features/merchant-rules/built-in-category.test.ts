import {
  builtInCategory,
  createBuiltInMatcher,
} from '@/features/merchant-rules/lib/built-in-category';
import { BUILT_IN_MERCHANTS } from '@/features/merchant-rules/lib/built-in-merchants';
import { describe, expect, it } from 'vitest';

const everyText = BUILT_IN_MERCHANTS.flatMap(
  ({ name, category, contains = [], nameStart = [] }) =>
    [...contains, ...nameStart].map((text) => [text, name, category] as const)
);

describe('builtInCategory', () => {
  it.each(everyText)('files %s (%s) as %s', (text, name, category) => {
    // The merchant alone, so another entry cannot answer for it.
    const own = createBuiltInMatcher(
      BUILT_IN_MERCHANTS.filter((merchant) => merchant.name === name)
    );
    expect(own(text)).toBe(category);
    expect(builtInCategory(text)).toBe(category);
    expect(builtInCategory(`${text.toUpperCase()} 123`)).toBe(category);
  });

  it.each([
    'Ryder Cafe',
    'Essong',
    'Gianti',
    'SP *Some Shop',
    'Grab* A-1',
    'The Guardian',
    'Fairpricer',
    'Megafairprice',
    'Unity',
    'Popular Steak',
    'NTUC',
    '',
    ' * ',
  ])('gives no answer for %j', (name) => {
    expect(builtInCategory(name)).toBeUndefined();
  });

  it.each([
    ['Shell Out', 'food_drink'],
    ['Shell Out @ Jurong', 'food_drink'],
    ['Shell Jurong', 'transport'],
    ['NETS FairPrice', 'groceries'],
    ['SQ *TOAST BOX', 'food_drink'],
    ['FP*Starbucks Raffles', 'food_drink'],
    ["McDonald's", 'food_drink'],
    ['McDonald’s Bedok', 'food_drink'],
    ['EZ-Link', 'transport'],
    ['Booking.com', 'travel'],
    ['Charles & Keith', 'shopping'],
    // The longer text wins, wherever the two sit in the name.
    ['FairPrice Xpress Esso Bedok', 'groceries'],
    ['Esso FairPrice Xpress', 'groceries'],
    // Starts with beats a longer contains text.
    ['Shell FairPrice', 'transport'],
  ])('files %j as %s', (name, category) => {
    expect(builtInCategory(name)).toBe(category);
  });

  it.each(['NETS Giant', 'SQ *Subway', 'FP*Shell'])(
    'keeps a start-only text from matching %j',
    (name) => {
      expect(builtInCategory(name)).toBeUndefined();
    }
  );

  it('gives no answer when equally good entries disagree', () => {
    const match = createBuiltInMatcher([
      { name: 'A', category: 'groceries', contains: ['alpha'] },
      { name: 'B', category: 'travel', contains: ['bravo'] },
      { name: 'C', category: 'groceries', contains: ['delta'] },
      { name: 'D', category: 'health', contains: ['zulu'] },
      { name: 'E', category: 'bills', contains: ['longer text'] },
    ]);
    expect(match('alpha bravo')).toBeUndefined();
    expect(match('bravo alpha')).toBeUndefined();
    expect(match('alpha delta')).toBe('groceries');
    expect(match('alpha delta bravo')).toBeUndefined();
    expect(match('alpha zulu')).toBe('groceries');
    expect(match('alpha bravo longer text')).toBe('bills');
  });
});

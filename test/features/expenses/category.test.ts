import { parseCaptureFragment } from '@/features/expenses/lib/capture';
import { resolveCategory } from '@/features/expenses/lib/category';
import { describe, expect, it } from 'vitest';

describe('resolveCategory', () => {
  it.each([
    ['food_drink', 'food_drink'],
    ['Food & Drink', 'food_drink'],
    ['food/drink', 'food_drink'],
    ['Food-and-Drink', 'food_drink'],
    ['fooddrink', 'food_drink'],
    ['Food', 'food_drink'],
    [' bill ', 'bills'],
    ['tr', 'transport'],
  ])('reads %j', (text, type) => {
    expect(resolveCategory(text)).toBe(type);
  });

  it.each(['', ' ', 'f', '12', 'zzz', 'drink'])('refuses %j', (text) => {
    expect(resolveCategory(text)).toBeNull();
  });

  it.each([
    ['Food', 'food_drink'],
    ['fooddrink', 'food_drink'],
    ['bill', 'bills'],
  ])('resolves the Shortcut cat %j', (cat, type) => {
    expect(parseCaptureFragment(`#amt=1&merchant=m&cat=${cat}`)?.cat).toBe(
      type
    );
  });
});

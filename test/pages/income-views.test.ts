import {
  incomeHref,
  parseIncomeView,
} from '@/app/dashboard/income/income-views';
import { describe, expect, it } from 'vitest';

describe('parseIncomeView', () => {
  it.each([
    ['tax', 'tax'],
    ['salary', 'salary'],
    ['bogus', 'salary'],
    [null, 'salary'],
    [undefined, 'salary'],
  ])('%s -> %s', (input, expected) => {
    expect(parseIncomeView(input)).toBe(expected);
  });
});

describe('incomeHref', () => {
  it('builds the tab and add params', () => {
    expect(incomeHref()).toBe('/dashboard/income');
    expect(incomeHref({ tax: true })).toBe('/dashboard/income?view=tax');
    expect(incomeHref({ tax: true, add: true })).toBe(
      '/dashboard/income?view=tax&add=record'
    );
  });
});

import { amountFromText, parseTypedNumber } from '@/lib/amount-text';
import { toCents } from '@/lib/money';
import { describe, expect, it } from 'vitest';

const EDGES = [
  '',
  '   ',
  'junk',
  '12abc',
  '-0',
  '0',
  'NaN',
  '1.005',
  '1,200.50',
  '1,20',
  ',',
  '999999999999.99',
  '999,999,999,999.99',
  ' 12.50 ',
  '1e3',
  '$12',
];

describe('amountFromText', () => {
  it.each(EDGES)('matches the inline comma removal for %j', (text) => {
    expect(amountFromText(text)).toBe(Number(text.replaceAll(',', '')));
    expect(toCents(amountFromText(text))).toBe(
      Math.round(Number(text.replaceAll(',', '')) * 100)
    );
  });

  it('keeps empty as 0 and junk as NaN', () => {
    expect(amountFromText('')).toBe(0);
    expect(amountFromText('junk')).toBeNaN();
    expect(amountFromText('1,200.50')).toBe(1200.5);
  });
});

describe('parseTypedNumber', () => {
  it.each([
    ['0', 0],
    ['3500', 3500],
    ['03500', 3500],
    ['1.', 1],
    ['.5', 0.5],
    [' 1.005 ', 1.005],
    ['0.123456', 0.123456],
    ['1,200', 1200],
    ['1,200.50', 1200.5],
    ['1,200.', 1200],
    ['999,999,999,999.99', 999999999999.99],
    ['999999999999', 999999999999],
    ['$1,200', 1200],
    ['$ 12', 12],
    ['$100', 100],
  ])('reads %j with or without a field currency', (text, value) => {
    expect(parseTypedNumber(text)).toBe(value);
    expect(parseTypedNumber(text, 'SGD')).toBe(value);
    expect(parseTypedNumber(text, 'USD')).toBe(value);
  });

  it.each([
    '',
    '   ',
    'junk',
    'NaN',
    'Infinity',
    '-0',
    '-5',
    '$-5',
    '(5)',
    '.',
    ',',
    '$',
    '1.2.3',
    '1e3',
    '1,20',
    '0,500',
    '12,34,567',
    '1200,000',
    '1,2000',
    '.5,000',
    '12 dollars',
    '€12',
    'EUR 12',
    '$$12',
    '12$',
    '9'.repeat(400),
  ])('refuses %j', (text) => {
    expect(parseTypedNumber(text)).toBeNull();
    expect(parseTypedNumber(text, 'SGD')).toBeNull();
    expect(parseTypedNumber(text, 'USD')).toBeNull();
  });

  it.each(['S$12', 'SGD 12', 'sgd12', 's$ 12'])(
    'reads %j only in an SGD field',
    (text) => {
      expect(parseTypedNumber(text, 'SGD')).toBe(12);
      expect(parseTypedNumber(text, 'USD')).toBeNull();
      expect(parseTypedNumber(text)).toBeNull();
    }
  );

  it.each(['US$12', 'USD 12', 'usd12', 'us$ 12'])(
    'reads %j only in a USD field',
    (text) => {
      expect(parseTypedNumber(text, 'USD')).toBe(12);
      expect(parseTypedNumber(text, 'SGD')).toBeNull();
      expect(parseTypedNumber(text)).toBeNull();
    }
  );
});

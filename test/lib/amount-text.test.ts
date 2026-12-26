import {
  amountFromText,
  parseCaptureAmountText,
  parseTypedNumber,
} from '@/lib/amount-text';
import {
  captureAmountTextSchema,
  captureCurrencyOf,
  captureCurrencySchema,
} from '@/lib/capture-fields';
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

const read = (amt: string, cur?: string) => {
  const amount = parseCaptureAmountText(amt);
  if (!amount) return null;
  const currency = captureCurrencyOf(
    amount.currency,
    captureCurrencySchema.parse(cur)
  );
  return [amount.cents, currency];
};

describe('captured amount text', () => {
  it.each([
    ['12.34', undefined, 1234, 'SGD'],
    ['$12.34', undefined, 1234, 'SGD'],
    ['S$1,234.50', undefined, 123450, 'SGD'],
    ['12.34 SGD', 'SGD', 1234, 'SGD'],
    ['$12.34', '$', 1234, 'SGD'],
    ['US$12.34', undefined, 1234, 'USD'],
    ['$12.34', 'USD', 1234, 'USD'],
    ['US$12.34', 'SGD', 1234, 'USD'],
    ['MYR 8.5', undefined, 850, 'MYR'],
    ['\u20ac12.34', 'GBP', 1234, 'XXX'],
    ['\u00a51200', undefined, 120000, 'XXX'],
    ['$12.34', 'Euros', 1234, 'XXX'],
    ['US$12.34', 'EUR', 1234, 'XXX'],
    ['US$12.34', 'US$', 1234, 'USD'],
  ])('reads %j with cur %j', (amt, cur, cents, currency) => {
    expect(read(amt, cur)).toEqual([cents, currency]);
  });

  it.each([
    ['$', undefined],
    ['S$', 'SGD'],
    ['s$', 'SGD'],
    ['SGD', 'SGD'],
    ['sgd', 'SGD'],
    ['chf', 'CHF'],
    ['US$', 'USD'],
    ['us$', 'USD'],
    ['A$', 'AUD'],
    ['HK$', 'HKD'],
    ['NZ$', 'NZD'],
    ['NT$', 'TWD'],
    ['CA$', 'CAD'],
    ['\u20ac', 'EUR'],
    ['\u00a3', 'GBP'],
    ['RM', 'MYR'],
    ['rm', 'MYR'],
    ['JP\u00a5', 'JPY'],
    ['CN\u00a5', 'CNY'],
    ['\u20a9', 'KRW'],
    ['\u20b9', 'INR'],
    ['\u20b1', 'PHP'],
    ['\u20ab', 'VND'],
    ['\u00a5', 'XXX'],
    ['Rs', 'XXX'],
    ['\u0e3f', 'XXX'],
    ['\u017fGD', 'XXX'],
    ['usd.', 'USD'],
  ])('maps the token %j to %j on either side', (token, currency) => {
    for (const amt of [`${token}12`, `${token} 12`, `12${token}`]) {
      expect(parseCaptureAmountText(amt), amt).toEqual({
        cents: 1200,
        currency,
      });
    }
    expect(captureCurrencySchema.parse(token)).toBe(currency);
  });

  it.each(['Euros', 'U S D', '-$', '123', 'US$ SGD'])(
    'reads an unrecognised cur %j as an unknown currency',
    (cur) => {
      expect(captureCurrencySchema.parse(cur)).toBe('XXX');
    }
  );

  it.each([
    '-$12.34',
    '$-12',
    '-12',
    '+12',
    '($12)',
    '$0.00',
    '0',
    '12,34',
    '1,23.4',
    '0,123',
    '12,34 \u20ac',
    '12.345',
    '$1 $2',
    '12 345',
    '$',
    '',
    'US$12.34 USD',
    'Euros 12',
    '.50',
    '$.50',
    '$ .50',
    'S$.50',
    's$.50',
    'SGD.50',
    'sgd.50',
    '12.',
    '1234567890123',
    '1,234,567,890,123',
  ])('refuses %j', (amt) => {
    expect(parseCaptureAmountText(amt)).toBeNull();
    expect(captureAmountTextSchema.safeParse(amt).success).toBe(false);
  });

  it.each([
    ['$. 12', 1200, 'SGD'],
    ['12 SGD.', 1200, 'SGD'],
    ['SGD. 12', 1200, 'SGD'],
    ['Rs.50', 5000, 'XXX'],
    ['RM.50', 5000, 'MYR'],
  ])('reads the dot in %j as part of the token', (amt, cents, currency) => {
    expect(read(amt)).toEqual([cents, currency]);
  });

  it('accepts twelve whole digits, grouped or not', () => {
    for (const amt of ['123456789012', '123,456,789,012']) {
      expect(parseCaptureAmountText(amt)?.cents).toBe(12_345_678_901_200);
    }
  });

  it('takes no-break and narrow no-break spaces', () => {
    for (const space of ['\u00a0', '\u202f']) {
      expect(read(`${space}US$${space}12.34${space}`)).toEqual([1234, 'USD']);
      expect(read(`12.34${space}SGD`)).toEqual([1234, 'SGD']);
    }
  });

  it('caps the raw text at 64 characters, spaces included', () => {
    expect(parseCaptureAmountText('$12'.padEnd(64))?.cents).toBe(1200);
    expect(parseCaptureAmountText('$12'.padEnd(65))).toBeNull();
    expect(captureCurrencySchema.parse('USD'.padEnd(64))).toBe('USD');
    expect(captureCurrencySchema.safeParse('USD'.padEnd(65)).success).toBe(
      false
    );
    expect(captureCurrencySchema.safeParse(' '.repeat(65)).success).toBe(false);
  });
});

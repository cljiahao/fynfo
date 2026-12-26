import { captureFragmentSchema } from '@/features/expenses/lib/capture';
import {
  captureAmountSchema,
  captureAmountTextSchema,
  captureAtSchema,
  captureCurrencyOf,
  captureCurrencySchema,
  captureMerchantSchema,
  parseCaptureAmountText,
} from '@/lib/capture-fields';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-23T04:00:00Z'));
});
afterEach(() => vi.useRealTimers());

describe('capture field rules', () => {
  it('parses amounts into positive cents', () => {
    expect(captureAmountSchema.parse('12.5')).toBe(1250);
    for (const bad of ['0', '-1', '1.234', 'S$2', '1,000']) {
      expect(captureAmountSchema.safeParse(bad).success).toBe(false);
    }
  });

  it('normalises currency and merchant', () => {
    expect(captureCurrencySchema.parse(' usd ')).toBe('USD');
    expect(captureCurrencySchema.parse(' ')).toBeUndefined();
    expect(captureCurrencySchema.parse('US')).toBe('XXX');
    expect(captureMerchantSchema.parse(' Kopi ')).toBe('Kopi');
    expect(captureMerchantSchema.safeParse(' ').success).toBe(false);
  });

  it('accepts an offset time inside the window', () => {
    expect(captureAtSchema.parse('2026-12-23T12:00:00 08:00')).toBe(
      '2026-12-23T12:00:00+08:00'
    );
    expect(captureAtSchema.parse('')).toBeUndefined();
    for (const bad of [
      '2026-12-23T12:00:00',
      '2026-12-26T12:00:00+08:00',
      '2025-01-01T12:00:00+08:00',
    ]) {
      expect(captureAtSchema.safeParse(bad).success).toBe(false);
    }
  });

  // The capture page holds its own copy of these rules; this keeps the two in step.
  it.each([
    ['amt', captureAmountTextSchema, ['12.5', 'US$12.5', '$0', '1.234', 'x']],
    ['cur', captureCurrencySchema, [' usd', '', 'US', 'x'.repeat(65)]],
    ['merchant', captureMerchantSchema, [' Kopi ', ' ', 'a'.repeat(257)]],
    [
      'at',
      captureAtSchema,
      ['2026-12-23T12:00:00 08:00', '2026-12-26T12:00:00+08:00', 'x'],
    ],
  ])('agrees with the capture page on %s', (field, schema, values) => {
    for (const value of values) {
      const page = captureFragmentSchema.safeParse({
        amt: '1',
        merchant: 'm',
        [field]: value,
      });
      expect(page.success, value).toBe(schema.safeParse(value).success);
    }
  });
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

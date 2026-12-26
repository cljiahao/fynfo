import { captureFragmentSchema } from '@/features/expenses/lib/capture';
import {
  captureAmountSchema,
  captureAmountTextSchema,
  captureAtSchema,
  captureCurrencySchema,
  captureMerchantSchema,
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

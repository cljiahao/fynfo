import { fromCents, round2, toCents } from '@/lib/money';
import { describe, expect, it } from 'vitest';

const EDGES = [
  0,
  -0,
  NaN,
  Infinity,
  -Infinity,
  0.1 + 0.2,
  1.005,
  -1.005,
  -0.001,
  2.675,
  1200.5,
  12.345,
  123456789012,
  999999999999.99,
];

describe('money', () => {
  it.each(EDGES)('matches the inline expressions for %d', (value) => {
    expect(toCents(value)).toBe(Math.round(value * 100));
    expect(round2(value)).toBe(Math.round(value * 100) / 100);
    expect(round2(value) || 0).toBe(Math.round(value * 100) / 100 || 0);
    expect(fromCents(value)).toBe(value / 100);
  });

  it('leaves -0 and NaN for the caller to handle', () => {
    expect(round2(-0)).toBe(-0);
    expect(round2(NaN)).toBeNaN();
    expect(toCents(1.005)).toBe(100);
    expect(toCents(1200.5)).toBe(120050);
  });
});

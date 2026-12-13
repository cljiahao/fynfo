import { expenseCaptureMarkerSchema } from '@/features/expenses/lib/capture';
import { describe, expect, it } from 'vitest';

const valid = {
  v: 1,
  card: 'DBS Altitude',
  at: '2026-12-10T12:30:00Z',
  sgd: false,
};

describe('expenseCaptureMarkerSchema', () => {
  it('accepts a well-formed marker', () => {
    expect(expenseCaptureMarkerSchema.safeParse(valid).success).toBe(true);
  });

  it.each([
    { ...valid, v: 2 },
    { ...valid, card: '' },
    { ...valid, at: 'yesterday' },
    { ...valid, sgd: 'yes' },
    { ...valid, extra: 1 },
    { v: 1 },
  ])('rejects %j', (input) => {
    expect(expenseCaptureMarkerSchema.safeParse(input).success).toBe(false);
  });
});

import { lastSingaporeMonth } from '@/features/review/lib/last-month';
import { expect, it } from 'vitest';

it('uses Singapore time across a month and year boundary', () => {
  expect(lastSingaporeMonth(new Date('2027-01-01T00:30:00+08:00'))).toBe(
    '2026-12'
  );
  expect(lastSingaporeMonth(new Date('2026-12-31T23:30:00Z'))).toBe('2026-12');
  expect(lastSingaporeMonth(new Date('2026-12-20T12:00:00Z'))).toBe('2026-11');
});

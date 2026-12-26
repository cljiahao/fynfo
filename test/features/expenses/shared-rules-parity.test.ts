import { deriveCaptureId } from '@/features/expenses/lib/capture-id';
import { captureAmountSchema } from '@/lib/capture-fields';
import { captureDedupeTag } from '@/lib/capture-ingest';
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

describe('held-entry typed amount', () => {
  const typedCents = (value: string): number | null => {
    const trimmed = value.trim();
    if (!/^\d{1,12}(\.\d{1,2})?$/.test(trimmed)) return null;
    const cents = Math.round(Number(trimmed) * 100);
    return cents > 0 ? cents : null;
  };

  it.each([
    '',
    'junk',
    '-0',
    '0',
    '0.00',
    'NaN',
    '1.005',
    '1.01',
    '1.5',
    '1,200.50',
    '999999999999.99',
    '1234567890123',
    ' 12.50 ',
    '12.',
    '.5',
    '$12',
    '1e3',
  ])('accepts the same text as before for %j', (text) => {
    expect(captureAmountSchema.safeParse(text.trim()).data ?? null).toBe(
      typedCents(text)
    );
  });
});

// Changing either output breaks duplicate detection against stored rows.
describe('pinned capture identities', () => {
  const merchant = '  Cafe\u0301  Kopi ';
  const at = '2026-12-13T10:15:30+08:00';

  it('derives the same capture id', () => {
    expect(
      deriveCaptureId(Buffer.alloc(32, 7), {
        amountCents: 1230,
        merchant,
        card: 'DBS',
        at,
      })
    ).toBe('cap_HSHJHiEfUjZ6cgUsEvDstBO0xDFZsdHW');
  });

  it('derives the same dedupe tag', () => {
    expect(
      captureDedupeTag('fynfo_cap_pin', {
        v: 1,
        amountCents: 1230,
        cur: 'SGD',
        merchant,
        at,
      })
    ).toBe('68567e2c0d16b92fa82b2e4e9b604b5023876fd97276456a923ffbd42e8b2e15');
  });
});

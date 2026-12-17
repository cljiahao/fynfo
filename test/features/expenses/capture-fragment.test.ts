import { parseCaptureFragment } from '@/features/expenses/lib/capture';
import { describe, expect, it } from 'vitest';

const at = new Date(Date.now() - 3_600_000).toISOString();

function hash(overrides: Record<string, string | undefined> = {}) {
  const base: Record<string, string | undefined> = {
    amt: '12.30',
    cur: 'SGD',
    merchant: 'Invented Cafe',
    card: 'Test Card',
    cat: 'food_drink',
    at,
    ...overrides,
  };
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(base)) {
    if (value !== undefined) params.set(key, value);
  }
  return `#${params.toString()}`;
}

describe('parseCaptureFragment', () => {
  it('parses a valid fragment into cents', () => {
    expect(parseCaptureFragment(hash())).toEqual({
      amountCents: 1230,
      sgd: true,
      merchant: 'Invented Cafe',
      card: 'Test Card',
      cat: 'food_drink',
      at,
    });
  });

  it('treats a missing currency as SGD', () => {
    expect(parseCaptureFragment(hash({ cur: undefined }))?.sgd).toBe(true);
  });

  it.each(['', '  '])('treats a blank currency %j as SGD', (cur) => {
    expect(parseCaptureFragment(hash({ cur }))?.sgd).toBe(true);
  });

  it('flags non-SGD currencies', () => {
    expect(parseCaptureFragment(hash({ cur: 'usd' }))?.sgd).toBe(false);
  });

  it.each([undefined, 'abc', '-5', '0', '0.00', '1.234', '1234567890123'])(
    'rejects amount %s',
    (amt) => {
      expect(parseCaptureFragment(hash({ amt }))).toBeNull();
    }
  );

  it.each([
    ['food_drink', 'food_drink'],
    ['FOOD_DRINK', 'food_drink'],
    [' Groceries ', 'groceries'],
    ['GROCERIES', 'groceries'],
    ['Food & Drink', 'food_drink'],
    ['food and drink', 'food_drink'],
    ['Food-Drink', 'food_drink'],
    ['food/drink', 'food_drink'],
    ['Other', 'other'],
    ['other', 'other'],
  ])('resolves cat %j to %s', (cat, expected) => {
    expect(parseCaptureFragment(hash({ cat }))?.cat).toBe(expected);
  });

  it('leaves an unresolvable or missing category null, not other', () => {
    expect(parseCaptureFragment(hash({ cat: 'Pizza!' }))?.cat).toBeNull();
    expect(parseCaptureFragment(hash({ cat: '' }))?.cat).toBeNull();
    expect(parseCaptureFragment(hash({ cat: undefined }))?.cat).toBeNull();
  });

  it('rejects over-long merchant, bad and far-future timestamps', () => {
    expect(
      parseCaptureFragment(hash({ merchant: 'x'.repeat(257) }))
    ).toBeNull();
    expect(parseCaptureFragment(hash({ at: 'yesterday' }))).toBeNull();
    expect(
      parseCaptureFragment(
        hash({ at: new Date(Date.now() + 3 * 86_400_000).toISOString() })
      )
    ).toBeNull();
    expect(
      parseCaptureFragment(hash({ at: '2020-01-01T00:00:00.000Z' }))
    ).toBeNull();
  });

  it('restores an unencoded plus in the offset', () => {
    const local = new Date(Date.now() - 3_600_000);
    const stamp = `${local.toISOString().slice(0, 19)}+08:00`;
    expect(
      parseCaptureFragment(`#amt=1&merchant=A&card=B&at=${stamp}`)?.at
    ).toBe(stamp);
  });

  it('rejects extra keys and malformed or oversize input', () => {
    expect(parseCaptureFragment(`${hash()}&extra=1`)).toBeNull();
    expect(parseCaptureFragment('')).toBeNull();
    expect(parseCaptureFragment('#')).toBeNull();
    expect(parseCaptureFragment(`#${'a=b&'.repeat(1000)}`)).toBeNull();
  });

  it('decodes unicode and reserved characters inside values', () => {
    const parsed = parseCaptureFragment(
      hash({ merchant: 'Caf\u00e9 & Co = 1' })
    );
    expect(parsed?.merchant).toBe('Caf\u00e9 & Co = 1');
  });
});

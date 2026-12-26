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
  // Shortcuts' URL Encode action, which writes spaces as %20.
  return `#${Object.entries(base)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => `${key}=${encodeURIComponent(value as string)}`)
    .join('&')}`;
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

  it.each(['$12.30', 'S$12.30', '12.30 SGD', '$\u00a012.30'])(
    'reads %j as Singapore dollars',
    (amt) => {
      expect(parseCaptureFragment(hash({ amt, cur: undefined }))).toMatchObject(
        { amountCents: 1230, sgd: true }
      );
    }
  );

  it.each([
    ['US$12.30', undefined],
    ['US$12.30', 'SGD'],
    ['$12.30', 'USD'],
    ['\u00a512.30', undefined],
    ['$12.30', 'Euros'],
    ['12.30', 'US'],
  ])('flags %j with cur %j as foreign', (amt, cur) => {
    expect(parseCaptureFragment(hash({ amt, cur }))).toMatchObject({
      amountCents: 1230,
      sgd: false,
    });
  });

  it('reads symbol amounts pasted without encoding', () => {
    expect(
      parseCaptureFragment('#amt=US$1,234.50&merchant=Cafe')
    ).toMatchObject({ amountCents: 123450, sgd: false });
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

  it('keeps parsing a legacy URLSearchParams-encoded link', () => {
    const legacy = `#amt=12.30&cur=SGD&merchant=Invented%20Cafe&card=Test%20Card&at=${encodeURIComponent(at)}`;
    expect(parseCaptureFragment(legacy)).toMatchObject({
      amountCents: 1230,
      merchant: 'Invented Cafe',
      card: 'Test Card',
      at,
    });
  });
});

describe('parseCaptureFragment un-encoded values', () => {
  const raw = (merchant: string, card = 'DBS Altitude', tail = '') =>
    `#amt=12.50&merchant=${merchant}&card=${card}&cur=SGD${tail}`;

  it.each([
    'M&S Food',
    'A+B Cafe',
    '50% Off Store',
    'Caf\u00e9 \u5496\u5561 Shop',
    'Foo #1 Bar',
    'Spaces  in   name',
  ])('keeps merchant %j verbatim', (merchant) => {
    const parsed = parseCaptureFragment(raw(merchant));
    expect(parsed?.merchant).toBe(merchant);
    expect(parsed?.card).toBe('DBS Altitude');
    expect(parsed?.amountCents).toBe(1250);
  });

  it('decodes valid escapes and keeps a malformed value raw', () => {
    expect(parseCaptureFragment(raw('100%25 Sale'))?.merchant).toBe(
      '100% Sale'
    );
    expect(parseCaptureFragment(raw('100%25 %ZZ'))?.merchant).toBe(
      '100%25 %ZZ'
    );
  });

  it('does not turn a plus in card into a space', () => {
    expect(parseCaptureFragment(raw('X', 'Visa+ Gold'))?.card).toBe(
      'Visa+ Gold'
    );
  });

  it('accepts un-encoded and encoded offsets in at', () => {
    const local = new Date(Date.now() - 3_600_000);
    const stamp = `${local.toISOString().slice(0, 19)}+08:00`;
    expect(parseCaptureFragment(raw('X', 'Y', `&at=${stamp}`))?.at).toBe(stamp);
    expect(
      parseCaptureFragment(raw('X', 'Y', `&at=${encodeURIComponent(stamp)}`))
        ?.at
    ).toBe(stamp);
  });

  it('allows a category after an un-encoded merchant', () => {
    const parsed = parseCaptureFragment(
      raw('M&S Food', 'Y', '&cat=Food & Drink')
    );
    expect(parsed?.merchant).toBe('M&S Food');
    expect(parsed?.cat).toBe('food_drink');
  });

  it('still rejects unknown keys, duplicates and a leading unknown key', () => {
    expect(parseCaptureFragment(`${raw('X')}&extra=1`)).toBeNull();
    expect(parseCaptureFragment(`${raw('X')}&amt=2`)).toBeNull();
    expect(
      parseCaptureFragment(`#junk=1${raw('X').replace('#', '&')}`)
    ).toBeNull();
  });
});

describe('parseCaptureFragment without at', () => {
  it('stamps the current time with an offset when at is absent or blank', () => {
    for (const hashValue of [hash({ at: undefined }), hash({ at: '' })]) {
      const before = Date.now();
      const stamp = parseCaptureFragment(hashValue)?.at ?? '';
      expect(stamp).toMatch(
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/
      );
      expect(Math.abs(Date.parse(stamp) - before)).toBeLessThan(5_000);
    }
  });

  it('still rejects an invalid explicit at', () => {
    expect(parseCaptureFragment(hash({ at: 'yesterday' }))).toBeNull();
  });
});

describe('parseCaptureFragment without card', () => {
  it('parses a fragment with no card and defaults it to empty', () => {
    const parsed = parseCaptureFragment(
      '#amt=12.50&cur=SGD&merchant=Invented%20Cafe'
    );
    expect(parsed?.card).toBe('');
    expect(parsed?.merchant).toBe('Invented Cafe');
  });

  it('still reads card from an older link', () => {
    const parsed = parseCaptureFragment(
      '#amt=12.50&cur=SGD&merchant=Invented%20Cafe&card=Test%20Card'
    );
    expect(parsed?.card).toBe('Test Card');
  });
});

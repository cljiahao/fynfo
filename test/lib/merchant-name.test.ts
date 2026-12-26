import { normalizeMerchant } from '@/lib/merchant-name';
import { describe, expect, it } from 'vitest';

// The copies this replaces. None but the last applied NFC.
const trimmedFirst = (value: string) =>
  value.trim().toLowerCase().replace(/\s+/g, ' ');
const collapsedFirst = (value: string) =>
  value.trim().replace(/\s+/g, ' ').toLowerCase();
const untrimmed = (value: string) => value.toLowerCase().replace(/\s+/g, ' ');
const withNfc = (value: string) =>
  value
    .normalize('NFC')
    .trim()
    .replace(/\s+/gu, ' ')
    .toLowerCase()
    .normalize('NFC');

const COMPOSED = [
  '',
  '   ',
  'junk',
  '  Cold   Storage \t SG ',
  'Cafe\u00a0Nero\n',
  '7-ELEVEN',
  'Caf\u00e9',
  'İstanbul Kebab',
  '1,200.50',
  '123456789012',
  '-0',
  'NaN',
];
const DECOMPOSED = 'Cafe\u0301';

describe('normalizeMerchant', () => {
  it.each([...COMPOSED, DECOMPOSED])('matches the NFC copy for %j', (value) => {
    expect(normalizeMerchant(value)).toBe(withNfc(value));
  });

  it.each(COMPOSED)('matches the copies without NFC for %j', (value) => {
    expect(normalizeMerchant(value)).toBe(trimmedFirst(value));
    expect(normalizeMerchant(value)).toBe(collapsedFirst(value));
    expect(normalizeMerchant(value)).toBe(untrimmed(value).trim());
  });

  it('treats decomposed and composed accents as the same merchant', () => {
    expect(normalizeMerchant(DECOMPOSED)).toBe(normalizeMerchant('CAF\u00c9'));
    expect(trimmedFirst(DECOMPOSED)).not.toBe(trimmedFirst('Caf\u00e9'));
  });
});

import {
  merchantOverlap,
  merchantTokens,
} from '@/features/merchant-rules/lib/merchant-tokens';
import { describe, expect, it } from 'vitest';

describe('merchantTokens', () => {
  it('lowercases and strips digits and store numbers', () => {
    expect(merchantTokens('STARBUCKS #1234 Orchard')).toEqual([
      'starbucks',
      'orchard',
    ]);
  });

  it('drops card-network prefixes and trailing country words', () => {
    expect(
      merchantTokens('VISA NETS PAYWAVE Cold Storage SINGAPORE SG')
    ).toEqual(['cold', 'storage']);
  });

  it('removes apostrophes instead of splitting', () => {
    expect(merchantTokens("McDonald's")).toEqual(['mcdonalds']);
  });

  it('keeps a name made only of noise words', () => {
    expect(merchantTokens('Apple Pay')).toEqual(['apple', 'pay']);
  });
});

describe('merchantOverlap', () => {
  it('divides shared tokens by the smaller token count', () => {
    expect(merchantOverlap('Starbucks', 'STARBUCKS ORCHARD 22')).toBe(1);
    expect(merchantOverlap('Cold Storage Jem', 'Cold Market')).toBe(0.5);
  });

  it('is 0 without shared tokens or with an empty side', () => {
    expect(merchantOverlap('Grab', 'Gojek')).toBe(0);
    expect(merchantOverlap('', 'Gojek')).toBe(0);
    expect(merchantOverlap('1234', 'Gojek')).toBe(0);
  });
});

import { merchantKey } from '@/features/import-review/lib/merchant-key';
import { describe, expect, it } from 'vitest';

describe('merchantKey', () => {
  it.each([
    ['  Kopi   Corner ', 'kopi corner'],
    ['KOPI CORNER 48213', 'kopi corner'],
    ['KOPI CORNER A1B2C3 SINGAPORE', 'kopi corner'],
    ['Kopi Corner SGP 48213 SG', 'kopi corner'],
    ['Kopi Corner 12', 'kopi corner 12'],
    ['7-ELEVEN', '7-eleven'],
    ['7-ELEVEN 100234 SG', '7-eleven'],
    ['AB 123456', 'ab 123456'],
    ['KFC SG', 'kfc'],
    ['SG', 'sg'],
    ['', ''],
  ])('reads %j as %j', (text, key) => {
    expect(merchantKey(text)).toBe(key);
  });

  it('keeps different shops apart', () => {
    expect(merchantKey('KOPI CORNER 48213')).not.toBe(
      merchantKey('KOPI HOUSE 48213')
    );
  });
});

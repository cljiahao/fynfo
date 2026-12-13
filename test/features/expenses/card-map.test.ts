import {
  cardLabelsForBank,
  cardMapSchema,
  resolveCardLabel,
  type CardMapEntry,
} from '@/features/expenses/lib/card-map';
import { describe, expect, it } from 'vitest';

const entries: CardMapEntry[] = [
  { walletCard: 'Alpha Pass', bank: 'dbs', cardLabel: 'DBS Alpha' },
  { walletCard: 'Beta Pass', bank: 'dbs', cardLabel: 'DBS Beta' },
  { walletCard: 'Gamma Pass', bank: 'hsbc', cardLabel: 'HSBC Gamma' },
];

describe('cardMapSchema', () => {
  it('accepts valid entries and an empty list', () => {
    expect(cardMapSchema.safeParse(entries).success).toBe(true);
    expect(cardMapSchema.safeParse([]).success).toBe(true);
  });

  it.each([
    ['unsupported bank', [{ ...entries[0], bank: 'uob' }]],
    ['paylah target', [{ ...entries[0], bank: 'paylah' }]],
    ['blank wallet name', [{ ...entries[0], walletCard: '  ' }]],
    ['blank label', [{ ...entries[0], cardLabel: '' }]],
    ['extra key', [{ ...entries[0], extra: 1 }]],
    [
      'duplicate wallet card',
      [entries[0], { ...entries[1], walletCard: 'alpha pass' }],
    ],
    [
      'too many',
      Array.from({ length: 51 }, (_, i) => ({
        ...entries[0],
        walletCard: `W${i}`,
      })),
    ],
  ])('rejects %s', (_name, value) => {
    expect(cardMapSchema.safeParse(value).success).toBe(false);
  });
});

describe('card label resolution', () => {
  it('lists labels only for card banks', () => {
    expect(cardLabelsForBank(entries, 'dbs')).toEqual([
      'DBS Alpha',
      'DBS Beta',
    ]);
    expect(cardLabelsForBank(entries, 'citibank')).toEqual([]);
    expect(cardLabelsForBank(entries, 'uob')).toEqual([]);
  });

  it('keeps a valid choice, defaults a lone label, otherwise none', () => {
    expect(resolveCardLabel(entries, 'dbs', 'DBS Beta')).toBe('DBS Beta');
    expect(resolveCardLabel(entries, 'dbs', null)).toBeNull();
    expect(resolveCardLabel(entries, 'dbs', 'HSBC Gamma')).toBeNull();
    expect(resolveCardLabel(entries, 'hsbc', null)).toBe('HSBC Gamma');
    expect(resolveCardLabel(entries, 'paylah', 'DBS Alpha')).toBeNull();
  });
});

import {
  normalizePensionAccount,
  pensionBalances,
} from '@/features/assets/lib/pension-account';
import { snapshotFormSchema } from '@/features/assets/schemas';
import { describe, expect, it } from 'vitest';

describe('normalizePensionAccount (spec 215)', () => {
  it.each([
    ['OA', 'OA'],
    [' oa ', 'OA'],
    ['CPF OA', 'OA'],
    ['cpf-sa', 'SA'],
    ['CPF_MA', 'MA'],
    ['Ordinary Account', 'OA'],
    ['special', 'SA'],
    ['MediSave', 'MA'],
    ['Retirement Account', 'RA'],
    ['RA', 'RA'],
    ['SRS', 'SRS'],
    ['Supplementary Retirement Scheme', 'SRS'],
    ['CPF OA (main)', 'OA'],
  ])('maps %j to %s', (raw, expected) => {
    expect(normalizePensionAccount(raw)).toBe(expected);
  });

  it.each(['', 'Other', 'CPF', 'OA SA', 'pension', null, undefined])(
    'refuses to guess %j',
    (raw) => {
      expect(normalizePensionAccount(raw)).toBeNull();
    }
  );
});

describe('pensionBalances', () => {
  it('sums per account, ignores other categories and counts unmapped rows', () => {
    expect(
      pensionBalances([
        { category: 'pension', account: 'OA', amount: 100 },
        { category: 'pension', account: 'CPF OA', amount: 50 },
        { category: 'pension', account: 'SRS', amount: 10 },
        { category: 'pension', account: 'Other', amount: 999 },
        { category: 'savings', account: 'OA', amount: 7 },
      ])
    ).toEqual({
      balances: { OA: 150, SA: 0, MA: 0, RA: 0, SRS: 10 },
      unmapped: 1,
    });
  });
});

describe('snapshotFormSchema pension rule', () => {
  const parse = (account: string, amount: number) =>
    snapshotFormSchema.safeParse({
      id: '2026-12',
      entries: [{ category: 'pension', account, amount }],
    });

  it('accepts the fixed names and blank placeholder rows', () => {
    for (const account of ['OA', 'SA', 'MA', 'RA', 'SRS'])
      expect(parse(account, 100).success).toBe(true);
    expect(parse('', 0).success).toBe(true);
  });

  it('rejects free text and a balance without an account', () => {
    const free = parse('CPF OA', 100);
    expect(free.success).toBe(false);
    expect(free.error?.issues[0]?.path).toEqual(['entries', 0, 'account']);
    expect(parse('', 100).success).toBe(false);
  });

  it('leaves other categories free text', () => {
    expect(
      snapshotFormSchema.safeParse({
        id: '2026-12',
        entries: [{ category: 'savings', account: 'Any bank', amount: 5 }],
      }).success
    ).toBe(true);
  });
});

import {
  merchantRulebookV1PayloadSchema,
  merchantRulesV1Schema,
  merchantRuleV1Schema,
} from '@/features/merchant-rules/schemas';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/features/expenses', async () => ({
  EXPENSE_TYPE_LABELS: (await import('@/features/expenses/constants'))
    .EXPENSE_TYPE_LABELS,
}));
const rule = {
  id: '851af27a-e752-4aa5-8294-44b02bd911ca',
  label: ' Example ',
  enabled: true,
  matchMode: 'exact',
  matchText: '  Café ',
  bank: null,
  displayName: 'Café',
  category: 'food_drink',
};
const payload = {
  schemaVersion: 1,
  requestId: 'ff65feb2-8ffa-427c-a057-8779580f162f',
  rules: [rule],
};

describe('merchant rule boundaries', () => {
  it('preserves all entered text rather than normalizing persisted values', () => {
    expect(merchantRulebookV1PayloadSchema.parse(payload)).toEqual(payload);
  });
  it.each([
    { label: '' },
    { label: '  ' },
    { label: 'x'.repeat(257) },
    { matchText: '---' },
    { matchText: 'x'.repeat(257) },
    { displayName: '' },
    { displayName: 'x'.repeat(257) },
    { displayName: null, category: null },
    { category: 'toString' },
    { category: 'unknown' },
    { bank: 'unknown' },
    { matchMode: 'regex' },
    { enabled: 'true' },
    { id: 'source:1:2' },
    { amount: 10 },
    { classification: 'expense' },
    { userId: 'some-owner' },
  ])('rejects unsupported fields or values: %j', (change) => {
    expect(merchantRuleV1Schema.safeParse({ ...rule, ...change }).success).toBe(
      false
    );
  });
  it('supports either suggested field independently and disabled rules', () => {
    expect(
      merchantRuleV1Schema.safeParse({
        ...rule,
        displayName: null,
        enabled: false,
      }).success
    ).toBe(true);
    expect(
      merchantRuleV1Schema.safeParse({ ...rule, category: null }).success
    ).toBe(true);
  });
  it('rejects duplicate identities and more than 500 rules', () => {
    expect(merchantRulesV1Schema.safeParse([rule, rule]).success).toBe(false);
    const rules = Array.from({ length: 501 }, (_, i) => ({
      ...rule,
      id: `851af27a-e752-4aa5-8294-${String(i).padStart(12, '0')}`,
    }));
    expect(merchantRulesV1Schema.safeParse(rules).success).toBe(false);
    expect(merchantRulesV1Schema.safeParse(rules.slice(0, 500)).success).toBe(
      true
    );
  });
  it('bounds UTF-8 payload size, including escaped JSON strings', () => {
    const rules = Array.from({ length: 100 }, (_, i) => ({
      ...rule,
      id: `851af27a-e752-4aa5-8294-${String(i).padStart(12, '0')}`,
      label: '界'.repeat(256),
      matchText: '界'.repeat(256),
      displayName: '界'.repeat(256),
    }));
    expect(
      merchantRulebookV1PayloadSchema.safeParse({ ...payload, rules }).success
    ).toBe(false);
  });
  it('parses v1 payloads with and without the starts mode and rejects unknown modes', () => {
    const withMode = (matchMode: string) => ({
      ...payload,
      rules: [{ ...rule, matchMode }],
    });
    for (const mode of ['exact', 'phrase', 'starts'])
      expect(
        merchantRulebookV1PayloadSchema.safeParse(withMode(mode)).success
      ).toBe(true);
    expect(
      merchantRulebookV1PayloadSchema.safeParse(withMode('regex')).success
    ).toBe(false);
  });
  it('accepts an empty retained rulebook and rejects unknown envelope versions/fields', () => {
    expect(
      merchantRulebookV1PayloadSchema.safeParse({ ...payload, rules: [] })
        .success
    ).toBe(true);
    expect(
      merchantRulebookV1PayloadSchema.safeParse({
        ...payload,
        schemaVersion: 2,
      }).success
    ).toBe(false);
    expect(
      merchantRulebookV1PayloadSchema.safeParse({
        ...payload,
        owner: 'unknown',
      }).success
    ).toBe(false);
  });
});

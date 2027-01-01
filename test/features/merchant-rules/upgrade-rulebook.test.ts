import {
  dismissedRuleLabel,
  moveDismissedRules,
  toRulesV1,
  upgradeRulebook,
} from '@/features/merchant-rules/lib/upgrade-rulebook';
import {
  merchantRulebookV1PayloadSchema,
  merchantRulebookV2PayloadSchema,
  saveRulebookSchema,
  storedRulebookSchema,
} from '@/features/merchant-rules/schemas';
import type {
  MerchantRule,
  MerchantRulebookPayload,
  MerchantRuleV1,
} from '@/features/merchant-rules/types';
import { encryptPayload } from '@/lib/crypto';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/features/expenses', async () => ({
  EXPENSE_TYPE_LABELS: (await import('@/features/expenses/constants'))
    .EXPENSE_TYPE_LABELS,
}));

const requestId = 'ff65feb2-8ffa-427c-a057-8779580f162f';
const stored = (over: Partial<MerchantRuleV1> = {}): MerchantRuleV1 => ({
  id: crypto.randomUUID(),
  label: 'Market',
  enabled: true,
  matchMode: 'starts',
  matchText: 'market',
  bank: null,
  displayName: null,
  category: 'groceries',
  ...over,
});
const memory = (over: Partial<MerchantRule> = {}): MerchantRule => ({
  id: crypto.randomUUID(),
  label: 'Market',
  enabled: true,
  matchMode: 'contains',
  matchTexts: ['market'],
  bank: null,
  displayName: null,
  category: 'groceries',
  ...over,
});
const dismissal = (text: string, over: Partial<MerchantRule> = {}) =>
  memory({
    enabled: false,
    label: dismissedRuleLabel(text),
    matchTexts: [text],
    ...over,
  });
const v2 = (over: Partial<MerchantRulebookPayload> = {}) => ({
  schemaVersion: 2 as const,
  requestId,
  rules: [memory()],
  dismissed: [],
  ...over,
});

describe('upgrade and write back', () => {
  it('returns a version 1 book unchanged after a load and a save', () => {
    const payload = {
      schemaVersion: 1 as const,
      requestId,
      rules: [
        stored(),
        stored({ matchMode: 'exact' }),
        stored({ matchMode: 'phrase', bank: 'uob' }),
        stored({ enabled: false, label: 'Dismissed: market' }),
      ],
    };
    const upgraded = upgradeRulebook(payload);
    expect(upgraded.rules.map((rule) => rule.matchMode)).toEqual([
      'contains',
      'exact',
      'phrase',
      'contains',
    ]);
    expect(upgraded.dismissed).toEqual([]);
    expect(
      JSON.stringify({ ...payload, rules: toRulesV1(upgraded.rules) })
    ).toBe(JSON.stringify(payload));
  });
  it('refuses to write what version 1 cannot hold', () => {
    expect(toRulesV1([memory({ matchMode: 'name_start' })])).toBeNull();
    expect(toRulesV1([memory({ matchTexts: ['a', 'b'] })])).toBeNull();
  });
  it('keeps the built-in opt-out and drops the default', () => {
    expect(upgradeRulebook(v2({ builtInMerchants: false }))).toHaveProperty(
      'builtInMerchants',
      false
    );
    expect(upgradeRulebook(v2({ builtInMerchants: true }))).not.toHaveProperty(
      'builtInMerchants'
    );
    expect(upgradeRulebook(v2())).not.toHaveProperty('builtInMerchants');
  });
});

describe('moving dismissal rows', () => {
  it('moves generated rows, including a cut one, and merges repeats', () => {
    const long = `${'x'.repeat(243)}😀😀`;
    const moved = moveDismissedRules(
      v2({
        rules: [
          dismissal('grab'),
          dismissal('grab'),
          dismissal(long),
          memory(),
        ],
        builtInMerchants: false,
      })
    );
    expect(moved.dismissed).toEqual(['grab', long]);
    expect(moved.rules).toHaveLength(1);
    expect(moved.builtInMerchants).toBe(false);
  });
  it('leaves anything the owner could have made', () => {
    const rules = [
      dismissal('a', { enabled: true }),
      dismissal('b', { bank: 'uob' }),
      dismissal('c', { displayName: 'C' }),
      dismissal('d', { label: 'Renamed' }),
      dismissal('e', { matchMode: 'phrase' }),
    ];
    expect(moveDismissedRules(v2({ rules }))).toEqual(v2({ rules }));
  });
  it('keeps the rows past the limit as rules', () => {
    const moved = moveDismissedRules(
      v2({
        rules: [dismissal('one more'), dismissal('t0')],
        dismissed: Array.from({ length: 300 }, (_, i) => `t${i}`),
      })
    );
    expect(moved.dismissed).toHaveLength(300);
    expect(moved.rules.map((rule) => rule.matchTexts[0])).toEqual(['one more']);
  });
});

describe('read and save limits', () => {
  const many = <T>(count: number, make: () => T) =>
    Array.from({ length: count }, make);
  const reads = (payload: unknown) =>
    storedRulebookSchema.safeParse(payload).success;
  const v1 = (count: number) => ({
    schemaVersion: 1,
    requestId,
    rules: many(count, () => stored()),
  });
  it('reads up to 500 rules, 20 names and 300 dismissals', () => {
    for (const count of [500, 501]) {
      expect(reads(v1(count))).toBe(count === 500);
      expect(reads(v2({ rules: many(count, () => memory()) }))).toBe(
        count === 500
      );
    }
    const names = (count: number) =>
      v2({ rules: [memory({ matchTexts: many(count, () => 'name') })] });
    expect(reads(names(20))).toBe(true);
    expect(reads(names(21))).toBe(false);
    expect(reads(names(0))).toBe(false);
    expect(reads(v2({ dismissed: many(300, () => 'gone') }))).toBe(true);
    expect(reads(v2({ dismissed: many(301, () => 'gone') }))).toBe(false);
  });
  it('saves version 1 only, up to 100 rules', () => {
    expect(merchantRulebookV1PayloadSchema.safeParse(v1(100)).success).toBe(
      true
    );
    expect(merchantRulebookV1PayloadSchema.safeParse(v1(101)).success).toBe(
      false
    );
    expect(
      saveRulebookSchema.safeParse({
        id: requestId,
        expectedRevision: '1',
        payload: v2(),
      }).success
    ).toBe(false);
  });
  it('reads 147,000 bytes, which still encrypts within the database limit', () => {
    const size = (payload: unknown) =>
      new TextEncoder().encode(JSON.stringify(payload)).length;
    const payload = v2({
      rules: many(400, () => memory({ matchTexts: ['x'.repeat(140)] })),
      dismissed: [],
    });
    let spare = 147_000 - size(payload);
    for (const rule of payload.rules) {
      const add = Math.min(spare, 56);
      rule.matchTexts = [rule.matchTexts[0] + 'x'.repeat(add)];
      spare -= add;
    }
    expect(size(payload)).toBe(147_000);
    expect(merchantRulebookV2PayloadSchema.safeParse(payload).success).toBe(
      true
    );
    expect(
      Buffer.byteLength(
        encryptPayload(JSON.stringify(payload), Buffer.alloc(32, 1))
      )
    ).toBeLessThanOrEqual(262_144);
    payload.rules[0].label += 'y';
    expect(merchantRulebookV2PayloadSchema.safeParse(payload).success).toBe(
      false
    );
  });
});

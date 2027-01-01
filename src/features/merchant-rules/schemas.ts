import { EXPENSE_TYPE_LABELS, type ExpenseType } from '@/lib/expense-types';
import { z } from 'zod';
import {
  MERCHANT_BANKS,
  MERCHANT_MATCH_MODES,
  MERCHANT_RULE_LIMITS,
  MERCHANT_RULE_READ_LIMITS,
  MERCHANT_V1_MATCH_MODES,
} from './constants';

const text = z
  .string()
  .min(1)
  .max(MERCHANT_RULE_LIMITS.text)
  .refine((value) => value.trim().length > 0, 'Enter a value.');
const category = z.custom<ExpenseType>(
  (value) =>
    typeof value === 'string' &&
    Object.prototype.hasOwnProperty.call(EXPENSE_TYPE_LABELS, value),
  'Choose an expense category.'
);
const merchantText = text.refine(
  (value) => /[\p{L}\p{N}]/u.test(value),
  'Enter merchant text.'
);

const ruleHead = {
  id: z.uuid(),
  label: text,
  enabled: z.boolean(),
};
const ruleTail = {
  bank: z.enum(MERCHANT_BANKS).nullable(),
  displayName: text.nullable(),
  category: category.nullable(),
};
const suggestsSomething = (rule: {
  displayName: string | null;
  category: ExpenseType | null;
}) => rule.displayName !== null || rule.category !== null;
const SUGGESTION_REQUIRED = 'Suggest a merchant name or category.';

export const merchantRuleSchema = z
  .strictObject({
    ...ruleHead,
    matchMode: z.enum(MERCHANT_MATCH_MODES),
    matchTexts: z
      .array(merchantText)
      .min(1)
      .max(MERCHANT_RULE_READ_LIMITS.names),
    ...ruleTail,
  })
  .refine(suggestsSomething, SUGGESTION_REQUIRED);

export const merchantRuleV1Schema = z
  .strictObject({
    ...ruleHead,
    matchMode: z.enum(MERCHANT_V1_MATCH_MODES),
    matchText: merchantText,
    ...ruleTail,
  })
  .refine(suggestsSomething, SUGGESTION_REQUIRED);

function ruleList<T extends z.ZodType<{ id: string }>>(rule: T, max: number) {
  return z
    .array(rule)
    .max(max)
    .refine(
      (rules) => new Set(rules.map((entry) => entry.id)).size === rules.length,
      'Rule identities must be unique.'
    );
}

export const merchantRulesSchema = ruleList(
  merchantRuleSchema,
  MERCHANT_RULE_READ_LIMITS.rules
);
export const merchantRulesV1Schema = ruleList(
  merchantRuleV1Schema,
  MERCHANT_RULE_READ_LIMITS.rules
);
export const dismissedTextsSchema = z
  .array(text)
  .max(MERCHANT_RULE_READ_LIMITS.dismissed);

const fits = (max: number) => (payload: unknown) =>
  new TextEncoder().encode(JSON.stringify(payload)).length <= max;
const TOO_LARGE = 'Merchant rules exceed the supported size.';

const payloadV1 = z.strictObject({
  schemaVersion: z.literal(1),
  requestId: z.uuid(),
  rules: merchantRulesV1Schema,
});
export const merchantRulebookV2PayloadSchema = z
  .strictObject({
    schemaVersion: z.literal(2),
    requestId: z.uuid(),
    rules: merchantRulesSchema,
    dismissed: dismissedTextsSchema,
    builtInMerchants: z.boolean().optional(),
  })
  .refine(fits(MERCHANT_RULE_READ_LIMITS.payloadBytes), TOO_LARGE);

/** Either stored version, for reading. */
export const storedRulebookSchema = z.union([
  payloadV1.refine(fits(MERCHANT_RULE_READ_LIMITS.payloadBytes), TOO_LARGE),
  merchantRulebookV2PayloadSchema,
]);

/** The only shape a save accepts. */
export const merchantRulebookV1PayloadSchema = payloadV1
  .extend({
    rules: ruleList(merchantRuleV1Schema, MERCHANT_RULE_LIMITS.rules),
  })
  .refine(fits(MERCHANT_RULE_LIMITS.payloadBytes), TOO_LARGE);

export const rulebookRevisionSchema = z
  .string()
  .regex(/^[1-9]\d{0,18}$/)
  .refine((value) => value.length < 19 || value <= '9223372036854775807');
export const saveRulebookSchema = z.strictObject({
  id: z.uuid(),
  expectedRevision: z
    .union([z.literal('0'), rulebookRevisionSchema])
    .refine((value) => value !== '9223372036854775807'),
  payload: merchantRulebookV1PayloadSchema,
});

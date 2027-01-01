import type { ExpenseType } from '@/lib/expense-types';
import type { z } from 'zod';
import type {
  merchantRulebookV2PayloadSchema,
  merchantRuleSchema,
  merchantRuleV1Schema,
  saveRulebookSchema,
  storedRulebookSchema,
} from './schemas';

export type MerchantRule = z.infer<typeof merchantRuleSchema>;
export type MerchantRuleV1 = z.infer<typeof merchantRuleV1Schema>;
/** The shape used in memory, whichever version was stored. */
export type MerchantRulebookPayload = z.infer<
  typeof merchantRulebookV2PayloadSchema
>;
export type StoredRulebookPayload = z.infer<typeof storedRulebookSchema>;
export type MerchantBank = NonNullable<MerchantRule['bank']>;
export type MerchantSuggestion = {
  displayName: string | null;
  category: ExpenseType | null;
};
export type MerchantMatch =
  | { status: 'none' }
  | {
      status: 'suggestion';
      tier: MerchantRule['matchMode'];
      rules: MerchantRule[];
      suggestion: MerchantSuggestion;
    }
  | {
      status: 'conflict';
      tier: MerchantRule['matchMode'];
      rules: MerchantRule[];
    };

export type MerchantDraft = {
  description: string;
  category: ExpenseType;
  manual: { description: boolean; category: boolean };
};

export type MerchantRulebook = {
  id: string;
  revision: string;
  /** The stored version, which the next save raises to 2. */
  version: 1 | 2;
  payload: MerchantRulebookPayload;
};
export type SaveRulebookInput = z.infer<typeof saveRulebookSchema>;
export type SaveRulebookOutcome =
  | { status: 'saved'; revision: string }
  | { status: 'not_saved' | 'unconfirmed' | 'conflict' };

import { YYYY_MM } from '@/lib/zod-utils';
import { z } from 'zod';
import { CATEGORIES } from './constants';
import { PENSION_ACCOUNTS } from './lib/pension-account';
import type { AssetCategory } from './types';

export const assetEntrySchema = z.object({
  category: z.enum(CATEGORIES as [AssetCategory, ...AssetCategory[]]),
  account: z.string(),
  amount: z.number().min(0, 'Amount must be positive'),
});

export const PENSION_ACCOUNT_MESSAGE = 'Choose OA, SA, MA, RA or SRS';

/**
 * A pension row with an amount must name one of PENSION_ACCOUNTS, so CPF figures
 * are never dropped or guessed. Blank rows the form adds per category stay valid.
 */
export const snapshotFormSchema = z
  .object({
    id: YYYY_MM,
    entries: z.array(assetEntrySchema),
  })
  .superRefine((value, ctx) => {
    value.entries.forEach((entry, index) => {
      if (entry.category !== 'pension') return;
      const account = entry.account.trim();
      if ((PENSION_ACCOUNTS as readonly string[]).includes(account)) return;
      if (account === '' && !(entry.amount > 0)) return;
      ctx.addIssue({
        code: 'custom',
        path: ['entries', index, 'account'],
        message: PENSION_ACCOUNT_MESSAGE,
      });
    });
  });

export type SnapshotFormValues = z.infer<typeof snapshotFormSchema>;

export const snapshotVersionSchema = z.object({
  snapshotId: z.string().min(1).max(200),
  revision: z
    .string()
    .regex(/^(0|[1-9][0-9]{0,18})$/)
    .refine((value) => value.length < 19 || value <= '9223372036854775807'),
});

export const snapshotEditReadSchema = snapshotVersionSchema.extend({
  id: YYYY_MM,
  entries: z.array(
    z.object({
      category: assetEntrySchema.shape.category,
      account: z.string().nullable(),
      amount: z.string(),
    })
  ),
});

export const plannerSettingsSchema = z.object({
  emergencyMonths: z.number().min(0),
  warChestMonths: z.number().min(0),
  titheEnabled: z.boolean(),
  tithePct: z.number().min(0).max(100),
  allowanceEnabled: z.boolean(),
  allowancePct: z.number().min(0).max(100),
  // Retired from the planner; still accepted so older exports import.
  householdHorizonMonths: z.number().int().min(1).max(120).optional(),
  expenseBufferPct: z.number().min(0).max(100).optional(),
  freedomRealReturnPct: z.number().min(0).max(12).nullable().optional(),
  freedomWithdrawalRatePct: z.number().min(1).max(10).nullable().optional(),
  freedomTargetYear: z.number().int().min(2000).max(2200).nullable().optional(),
  insurancePct: z.number().min(0).max(100).nullable().optional(),
  dividendSpendThresholdPct: z.number().min(0).max(100).nullable().optional(),
  dividendSpendSharePct: z.number().min(0).max(100).nullable().optional(),
});

// Bounds apply only to saved snapshots, not the live planner contract.
export const scenarioInputsSchema = z.strictObject({
  salary: z.number().min(0).max(1e9),
  expenses: z.number().min(0).max(1e9),
  emergencyMonths: z.number().min(0).max(120),
  warChestMonths: z.number().min(0).max(120),
  titheEnabled: z.boolean(),
  tithePctInput: z.number().min(0).max(100),
  allowanceEnabled: z.boolean(),
  allowancePctInput: z.number().min(0).max(100),
  currentSavings: z.number().min(-1e9).max(1e9),
  currentBonds: z.number().min(-1e9).max(1e9),
  householdMonthlyDeduction: z.number().min(0).max(1e9).optional(),
  // Ignored by the planner; kept so older saved scenarios still parse.
  householdReserve: z.number().min(0).max(1e9).optional(),
  expenseBufferPct: z.number().min(0).max(100).optional(),
  insurancePctInput: z.number().min(0).max(100).optional(),
});

export const dividendAllowanceSchema = z.object({
  spendThresholdPct: z.number().min(0).max(100),
  spendSharePct: z.number().min(0).max(100),
});
export type DividendAllowanceInput = z.infer<typeof dividendAllowanceSchema>;

export const scenarioPayloadSchema = z.strictObject({
  schemaVersion: z.literal(1),
  name: z.string().trim().min(1).max(80),
  model: z.enum(['allocation-flat-cpf-v1', 'allocation-cpf-v2']),
  currency: z.literal('SGD'),
  capturedAt: z.iso.datetime(),
  sourceSnapshotMonth: YYYY_MM.optional(),
  inputs: scenarioInputsSchema,
});

export const scenarioRevisionSchema = z
  .string()
  .regex(/^[1-9]\d{0,18}$/)
  .refine(
    (value) =>
      /^[1-9]\d{0,18}$/.test(value) &&
      BigInt(value) <= BigInt('9223372036854775807')
  );
export const scenarioIdentitySchema = z.strictObject({
  id: z.uuid(),
  revision: scenarioRevisionSchema,
});
export const createScenarioSchema = z.strictObject({
  creationRequestId: z.uuid(),
  payload: scenarioPayloadSchema,
});
export const updateScenarioSchema = scenarioIdentitySchema.extend({
  payload: scenarioPayloadSchema,
});

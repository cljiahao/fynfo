import { z } from 'zod';

// Plaintext schemas of the sealed views, shared by the publisher and the published
// JSON schemas in docs/api/v1.

export const PLANNING_MAX_MONEY = 1_000_000_000;
/** More goals than this omit the key rather than publishing a partial list. */
export const PLANNING_MAX_GOALS = 50;

const money = z.number().min(0).max(PLANNING_MAX_MONEY);
const months = z.number().min(0).max(120);

const cpfSchema = z.strictObject({
  oa: money,
  sa: money,
  ma: money,
  ra: money,
  srs: money,
  as_of: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
});

const reservesSchema = z.strictObject({
  emergency_target: money,
  emergency_months: months,
  war_chest_target: money,
  war_chest_months: months,
  savings: money,
  bonds: money,
});

const goalSchema = z.strictObject({
  name: z.string().min(1).max(80),
  target: money,
  contributed: money,
  remaining: money,
  own_share: z.number().min(0).max(1),
  target_date: z.iso.date().nullable(),
});

/** The `planning` view's plaintext; every key but `v` and `as_of` is optional and absent means unknown. */
export const planningViewSchema = z.strictObject({
  v: z.literal(1),
  as_of: z.iso.date(),
  cpf: cpfSchema.optional(),
  reserves: reservesSchema.optional(),
  goals: z.array(goalSchema).max(PLANNING_MAX_GOALS).optional(),
  birth_year: z.number().int().min(1900).max(2100).optional(),
});

export type PlanningView = z.infer<typeof planningViewSchema>;

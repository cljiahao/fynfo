import 'server-only';

import { seal } from '@/lib/sealed-box';
import { z } from 'zod';
import { MAX_HOLDINGS } from '../lib/holdings-limit';

export { MAX_HOLDINGS };

export const MAX_MONEY = 1_000_000_000;

export const HOLDING_MARKETS = ['SG', 'US'] as const;

// Ticker, market and share count only: cost and value stay out of the summary.
export const holdingSchema = z.strictObject({
  ticker: z.string().min(1).max(20),
  market: z.enum(HOLDING_MARKETS),
  shares: z.number().positive().finite(),
});
export const holdingsSchema = z.array(holdingSchema).max(MAX_HOLDINGS);

const moneySchema = z.number().min(0).max(MAX_MONEY);
const marketInvestableSchema = z.strictObject({
  quarterly: moneySchema,
  quarter_remaining: moneySchema,
  deployable_cash: moneySchema,
});
// SGD figures from the planner; the RSP DCA is excluded by construction.
export const investableSchema = z.strictObject({
  sg: marketInvestableSchema,
  us: marketInvestableSchema,
});

export const publishInputSchema = z.strictObject({
  surplus: z.number().min(-MAX_MONEY).max(MAX_MONEY),
  // Absent means the planner inputs were not loaded; it is never sent as zeros.
  investable: investableSchema.optional(),
  // Absent means the trades were unavailable; [] means there are genuinely no positions.
  holdings: holdingsSchema.optional(),
});

// What callers open from the sealed summary.
const summaryPlaintextSchema = z.strictObject({
  surplus: z.number().min(-MAX_MONEY).max(MAX_MONEY),
  currency: z.literal('SGD'),
  as_of: z.iso.date(),
  investable: investableSchema.optional(),
  holdings: holdingsSchema.optional(),
});

const CALLER_ROWS = z.array(
  z.object({
    id: z.uuid(),
    x25519_public_key: z.string().regex(/^[A-Za-z0-9+/]{43}=$/),
    scopes: z.array(z.string()),
    revoked_at: z.string().nullable(),
  })
);

export function unavailable(): never {
  throw new Error('Investment settings unavailable');
}

export function buildSummaryPlaintext(
  surplus: number,
  now: Date,
  holdings?: z.infer<typeof holdingsSchema>,
  investable?: z.infer<typeof investableSchema>
): string {
  return JSON.stringify(
    summaryPlaintextSchema.parse({
      surplus,
      currency: 'SGD',
      as_of: now.toISOString().slice(0, 10),
      ...(investable === undefined ? {} : { investable }),
      ...(holdings === undefined ? {} : { holdings }),
    })
  );
}

export type SealTarget = { callerId: string; sealed: string };

/** Revoked callers and callers without summary:read never receive a summary. */
export function sealForEligibleCallers(
  callerRows: unknown,
  plaintext: string
): SealTarget[] {
  const parsed = CALLER_ROWS.safeParse(callerRows);
  if (!parsed.success) return unavailable();
  return parsed.data
    .filter((c) => c.revoked_at === null && c.scopes.includes('summary:read'))
    .map((c) => ({
      callerId: c.id,
      sealed: seal(Buffer.from(c.x25519_public_key, 'base64'), plaintext),
    }));
}

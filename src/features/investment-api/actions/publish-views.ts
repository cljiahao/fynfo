'use server';

import { publishView } from '@/integrations/services/invest-api-rpc';
import { requireActionContext } from '@/lib/action-guard';
import {
  cashflowViewSchema,
  planningViewSchema,
  portfolioViewSchema,
  taxViewSchema,
} from '@/lib/api-v1/view-schemas';
import { viewScope, type ViewName } from '@/lib/api-v1/views';
import { seal } from '@/lib/sealed-box';
import { z } from 'zod';

// One key per view in the registry; a view left out is not published this time.
const publishViewsInputSchema = z.strictObject({
  planning: planningViewSchema.optional(),
  cashflow: cashflowViewSchema.optional(),
  portfolio: portfolioViewSchema.optional(),
  tax: taxViewSchema.optional(),
});

const CALLER_ROWS = z.array(
  z.object({
    id: z.uuid(),
    x25519_public_key: z.string().regex(/^[A-Za-z0-9+/]{43}=$/),
    scopes: z.array(z.string()),
    revoked_at: z.string().nullable(),
  })
);

function unavailable(): never {
  throw new Error('Investment views unavailable');
}

/**
 * Seals each view in the input for every non-revoked caller holding that view's scope,
 * inside the unlocked session (constitution §2.1); the user id comes from the session. Returns
 * how many caller-view pairs were stored.
 */
export async function publishInvestmentViews(
  input: unknown
): Promise<{ published: number }> {
  const { userId, supabase } = await requireActionContext();
  const parsed = publishViewsInputSchema.safeParse(input);
  if (!parsed.success) return unavailable();
  const views = (Object.entries(parsed.data) as [ViewName, unknown][]).filter(
    ([, value]) => value !== undefined
  );
  if (views.length === 0) return { published: 0 };

  const { data, error } = await supabase
    .from('invest_api_callers')
    .select('id, x25519_public_key, scopes, revoked_at')
    .eq('user_id', userId);
  if (error) return unavailable();
  const callers = CALLER_ROWS.safeParse(data);
  if (!callers.success) return unavailable();

  const targets = views.flatMap(([view, value]) => {
    const plaintext = Buffer.from(JSON.stringify(value));
    return callers.data
      .filter(
        (c) => c.revoked_at === null && c.scopes.includes(viewScope(view))
      )
      .map((c) => ({
        callerId: c.id,
        view,
        sealed: seal(Buffer.from(c.x25519_public_key, 'base64'), plaintext),
      }));
  });
  const results = await Promise.allSettled(
    targets.map((t) => publishView(userId, t.callerId, t.view, t.sealed))
  );
  const published = results.filter((r) => r.status === 'fulfilled').length;
  // One caller's failure must not block the others; only a total failure is an error.
  if (targets.length > 0 && published === 0) return unavailable();
  return { published };
}

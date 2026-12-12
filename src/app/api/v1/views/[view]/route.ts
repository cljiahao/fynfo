import { getSealedView } from '@/integrations/services/invest-api-rpc';
import { guarded, jsonResponse } from '@/lib/api-v1/guard';
import { isViewName, viewScope } from '@/lib/api-v1/views';
import { withLogging } from '@/lib/utils/with-logging';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ view: string }> };

// View names are public (docs/api/v1.md), so an unknown one is a plain 404 before any
// authentication, audit or rate-limit work.
export const GET = withLogging('api.v1.views', async (req, ctx) => {
  const { view } = await (ctx as RouteContext).params;
  if (!isViewName(view)) return jsonResponse({ error: 'not_found' }, 404);
  return guarded([viewScope(view)], async ({ key }) => {
    const stored = await getSealedView(key.callerId, view);
    if (!stored) return jsonResponse({ error: 'not_found' }, 404);
    return jsonResponse({
      view,
      sealed: stored.sealed,
      published_at: stored.publishedAt,
    });
  })(req);
});

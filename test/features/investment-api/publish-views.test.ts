import { generateJournalKeyPair, open } from '@/lib/sealed-box';
import crypto from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeTableStub } from './stub-supabase';

const USER_ID = '11111111-1111-4111-8111-111111111111';
let stub: ReturnType<typeof makeTableStub>;
const publishView = vi.fn();

vi.mock('@/lib/action-guard', () => ({
  requireActionContext: async () => ({
    userId: USER_ID,
    dek: crypto.randomBytes(32),
    supabase: stub.client,
  }),
}));
vi.mock('@/integrations/services/invest-api-rpc', () => ({
  publishView: (...args: unknown[]) => publishView(...args),
}));

const { publishInvestmentViews } =
  await import('@/features/investment-api/actions/publish-views');

const PLANNING = { v: 1, as_of: '2026-12-12', birth_year: 1995 };

function caller(scopes: string[], revoked_at: string | null = null) {
  const pair = generateJournalKeyPair();
  return {
    pair,
    row: {
      id: crypto.randomUUID(),
      x25519_public_key: pair.publicKey.toString('base64'),
      scopes,
      revoked_at,
    },
  };
}

beforeEach(() => {
  publishView.mockReset();
  publishView.mockResolvedValue(undefined);
});

describe('publishInvestmentViews (spec 215)', () => {
  it('seals the view only for active callers holding its scope', async () => {
    const atlas = caller(['summary:read', 'view:planning:read']);
    const ballast = caller(['summary:read']);
    const revoked = caller(['view:planning:read'], '2026-12-01');
    stub = makeTableStub({
      invest_api_callers: [atlas.row, ballast.row, revoked.row],
    });
    const result = await publishInvestmentViews({ planning: PLANNING });
    expect(result).toEqual({ published: 1 });
    expect(publishView).toHaveBeenCalledTimes(1);
    const [user, callerId, view, sealed] = publishView.mock.calls[0] as [
      string,
      string,
      string,
      string,
    ];
    expect([user, callerId, view]).toEqual([USER_ID, atlas.row.id, 'planning']);
    expect(JSON.parse(open(atlas.pair.privateKey, sealed).toString())).toEqual(
      PLANNING
    );
  });

  it('publishes nothing when no view is given', async () => {
    stub = makeTableStub({ invest_api_callers: [] });
    expect(await publishInvestmentViews({})).toEqual({ published: 0 });
    expect(publishView).not.toHaveBeenCalled();
  });

  it('rejects an invalid view or unknown keys without publishing', async () => {
    stub = makeTableStub({
      invest_api_callers: [caller(['view:planning:read']).row],
    });
    await expect(
      publishInvestmentViews({ planning: { ...PLANNING, extra: 1 } })
    ).rejects.toThrow();
    await expect(
      publishInvestmentViews({ cashflow: { v: 1 } })
    ).rejects.toThrow();
    expect(publishView).not.toHaveBeenCalled();
  });

  it('fails only when every publish failed', async () => {
    const a = caller(['view:planning:read']);
    const b = caller(['view:planning:read']);
    stub = makeTableStub({ invest_api_callers: [a.row, b.row] });
    publishView.mockRejectedValueOnce(new Error('one down'));
    expect(await publishInvestmentViews({ planning: PLANNING })).toEqual({
      published: 1,
    });
    publishView.mockRejectedValue(new Error('all down'));
    await expect(
      publishInvestmentViews({ planning: PLANNING })
    ).rejects.toThrow();
  });
});

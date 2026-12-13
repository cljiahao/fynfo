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

describe('publishInvestmentViews: cashflow (spec 216)', () => {
  const CASHFLOW = { v: 1, as_of: '2026-12-12', owed_to_me: 120 };

  it('seals cashflow only for active callers holding view:cashflow:read', async () => {
    const atlas = caller([
      'summary:read',
      'view:planning:read',
      'view:cashflow:read',
    ]);
    const plannerOnly = caller(['view:planning:read']);
    const revoked = caller(['view:cashflow:read'], '2026-12-01');
    stub = makeTableStub({
      invest_api_callers: [atlas.row, plannerOnly.row, revoked.row],
    });
    const result = await publishInvestmentViews({ cashflow: CASHFLOW });
    expect(result).toEqual({ published: 1 });
    const [, callerId, view, sealed] = publishView.mock.calls[0] as [
      string,
      string,
      string,
      string,
    ];
    expect([callerId, view]).toEqual([atlas.row.id, 'cashflow']);
    expect(JSON.parse(open(atlas.pair.privateKey, sealed).toString())).toEqual(
      CASHFLOW
    );
  });

  it('publishes planning and cashflow together, each to its own scope holders', async () => {
    const atlas = caller(['view:planning:read', 'view:cashflow:read']);
    const plannerOnly = caller(['view:planning:read']);
    stub = makeTableStub({
      invest_api_callers: [atlas.row, plannerOnly.row],
    });
    const result = await publishInvestmentViews({
      planning: PLANNING,
      cashflow: CASHFLOW,
    });
    expect(result).toEqual({ published: 3 });
    const pairs = publishView.mock.calls.map((call) => [call[1], call[2]]);
    expect(pairs).toEqual(
      expect.arrayContaining([
        [atlas.row.id, 'planning'],
        [plannerOnly.row.id, 'planning'],
        [atlas.row.id, 'cashflow'],
      ])
    );
    expect(pairs).not.toContainEqual([plannerOnly.row.id, 'cashflow']);
  });

  it('publishes nothing when no caller holds the cashflow scope', async () => {
    stub = makeTableStub({
      invest_api_callers: [caller(['view:planning:read']).row],
    });
    expect(await publishInvestmentViews({ cashflow: CASHFLOW })).toEqual({
      published: 0,
    });
    expect(publishView).not.toHaveBeenCalled();
  });

  it('rejects a cashflow view with unknown keys', async () => {
    stub = makeTableStub({
      invest_api_callers: [caller(['view:cashflow:read']).row],
    });
    await expect(
      publishInvestmentViews({ cashflow: { ...CASHFLOW, names: ['Bob'] } })
    ).rejects.toThrow();
    expect(publishView).not.toHaveBeenCalled();
  });
});

describe('publishInvestmentViews: portfolio (spec 217)', () => {
  const PORTFOLIO = {
    v: 1,
    as_of: '2026-12-12',
    markets: { sg: { cost: 1000, value: 1100, unrealised: 100, realised: 5 } },
  };

  it('seals portfolio only for active callers holding view:portfolio:read', async () => {
    const atlas = caller([
      'summary:read',
      'view:planning:read',
      'view:cashflow:read',
      'view:portfolio:read',
    ]);
    const older = caller(['summary:read', 'view:cashflow:read']);
    const revoked = caller(['view:portfolio:read'], '2026-12-01');
    stub = makeTableStub({
      invest_api_callers: [atlas.row, older.row, revoked.row],
    });
    const result = await publishInvestmentViews({ portfolio: PORTFOLIO });
    expect(result).toEqual({ published: 1 });
    const [, callerId, view, sealed] = publishView.mock.calls[0] as [
      string,
      string,
      string,
      string,
    ];
    expect([callerId, view]).toEqual([atlas.row.id, 'portfolio']);
    expect(JSON.parse(open(atlas.pair.privateKey, sealed).toString())).toEqual(
      PORTFOLIO
    );
  });

  it('rejects a portfolio view with unknown keys', async () => {
    stub = makeTableStub({
      invest_api_callers: [caller(['view:portfolio:read']).row],
    });
    await expect(
      publishInvestmentViews({
        portfolio: { ...PORTFOLIO, broker: 'Moomoo' },
      })
    ).rejects.toThrow();
    expect(publishView).not.toHaveBeenCalled();
  });
});

describe('publishInvestmentViews: tax (spec 218)', () => {
  const TAX = {
    v: 1,
    as_of: '2026-12-12',
    income_year: 2026,
    ya: 2027,
    estimate: true,
    deadline: { date: '2026-12-31', days_left: 19 },
    relief_value: {
      per_dollar_pct: 7,
      srs: { room: 15_300, tax_saved_if_filled: 780.5 },
    },
  };

  it('seals tax only for active callers holding view:tax:read', async () => {
    const atlas = caller([
      'summary:read',
      'view:planning:read',
      'view:cashflow:read',
      'view:portfolio:read',
      'view:tax:read',
    ]);
    const older = caller(['summary:read', 'view:portfolio:read']);
    const revoked = caller(['view:tax:read'], '2026-12-01');
    stub = makeTableStub({
      invest_api_callers: [atlas.row, older.row, revoked.row],
    });
    const result = await publishInvestmentViews({ tax: TAX });
    expect(result).toEqual({ published: 1 });
    const [, callerId, view, sealed] = publishView.mock.calls[0] as [
      string,
      string,
      string,
      string,
    ];
    expect([callerId, view]).toEqual([atlas.row.id, 'tax']);
    expect(JSON.parse(open(atlas.pair.privateKey, sealed).toString())).toEqual(
      TAX
    );
  });

  it('rejects a tax view that is not marked as an estimate or has unknown keys', async () => {
    stub = makeTableStub({
      invest_api_callers: [caller(['view:tax:read']).row],
    });
    await expect(
      publishInvestmentViews({ tax: { ...TAX, estimate: false } })
    ).rejects.toThrow();
    await expect(
      publishInvestmentViews({ tax: { ...TAX, advice: 'top up' } })
    ).rejects.toThrow();
    expect(publishView).not.toHaveBeenCalled();
  });
});

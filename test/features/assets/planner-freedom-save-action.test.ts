import {
  saveDividendAllowance,
  saveFreedomAssumptions,
} from '@/features/assets/actions/planner-actions';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  makeFakeSupabase,
  type FakeSupabaseOptions,
} from '../../helpers/fake-supabase';

const session = vi.hoisted(() => ({
  user: null as { id: string } | null,
  dek: null as Buffer | null,
}));
let fake: ReturnType<typeof makeFakeSupabase>;

vi.mock('@/integrations/services/supabase', () => ({
  createSupabaseServerClient: async () => ({
    ...fake.client,
    auth: {
      getUser: async () => ({ data: { user: session.user }, error: null }),
    },
  }),
}));
vi.mock('@/lib/keystore', () => ({
  getVaultDekSession: async () => session.dek,
}));
vi.mock('@/lib/household-keystore', () => ({
  getHouseholdKhSession: async () => null,
}));

const INPUT = { realReturnPct: 4, withdrawalRatePct: 3.5, targetYear: 2050 };
const COLUMNS = {
  freedom_real_return_pct: 4,
  freedom_withdrawal_rate_pct: 3.5,
  freedom_target_year: 2050,
};
const found = () => ({ data: [{ id: 'row-1' }], error: null });
const notFound = () => ({ data: [], error: null });

function setSupabase(opts: FakeSupabaseOptions) {
  fake = makeFakeSupabase(opts);
}

beforeEach(() => {
  session.user = { id: 'user-1' };
  session.dek = Buffer.alloc(32);
  setSupabase({ updateResult: found });
});

describe('saveFreedomAssumptions', () => {
  it("updates only the three columns of the owner's row", async () => {
    await expect(saveFreedomAssumptions(INPUT)).resolves.toBe(true);
    expect(fake.calls.update).toEqual([COLUMNS]);
    expect(fake.calls.insert).toHaveLength(0);
    expect(fake.calls.upsert).toHaveLength(0);
  });

  it('inserts a row with the defaults when there is none', async () => {
    setSupabase({ updateResult: notFound });
    await saveFreedomAssumptions(INPUT);
    expect(fake.calls.insert).toEqual([
      {
        id: expect.any(String),
        user_id: 'user-1',
        emergency_months: 3,
        war_chest_months: 9,
        tithe_enabled: true,
        tithe_pct: 10,
        allowance_enabled: false,
        allowance_pct: 5,
        ...COLUMNS,
      },
    ]);
  });

  it('updates the row another save created first', async () => {
    setSupabase({
      updateResult: (call) => (call === 0 ? notFound() : found()),
      insertError: { code: '23505', message: 'duplicate' },
    });
    await expect(saveFreedomAssumptions(INPUT)).resolves.toBe(true);
    expect(fake.calls.update).toEqual([COLUMNS, COLUMNS]);
  });

  it('writes null for a blank field', async () => {
    await saveFreedomAssumptions({
      realReturnPct: null,
      withdrawalRatePct: null,
      targetYear: null,
    });
    expect(fake.calls.update).toEqual([
      {
        freedom_real_return_pct: null,
        freedom_withdrawal_rate_pct: null,
        freedom_target_year: null,
      },
    ]);
  });

  it('reports nothing stored while the columns are missing', async () => {
    setSupabase({
      updateResult: () => ({
        data: null,
        error: { code: '42703', message: 'column does not exist' },
      }),
    });
    await expect(saveFreedomAssumptions(INPUT)).resolves.toBe(false);
    expect(fake.calls.insert).toHaveLength(0);
  });

  it('keeps database detail out of the error', async () => {
    setSupabase({
      updateResult: () => ({
        data: null,
        error: { code: '23514', message: 'violates check planner_settings' },
      }),
    });
    await expect(saveFreedomAssumptions(INPUT)).rejects.toThrow(
      'planner write failed'
    );
  });

  it.each([
    ['there is no session', 'user', 'Unauthorized'],
    ['the vault is locked', 'dek', 'Vault is locked'],
  ] as const)('touches nothing when %s', async (_name, missing, message) => {
    session[missing] = null;
    await expect(saveFreedomAssumptions(INPUT)).rejects.toThrow(message);
    expect(fake.calls.from).toHaveLength(0);
  });

  it.each([
    { ...INPUT, realReturnPct: 13 },
    { ...INPUT, withdrawalRatePct: 0 },
    { ...INPUT, targetYear: 2040.5 },
    { realReturnPct: 4 } as typeof INPUT,
  ])('rejects invalid input %o', async (input) => {
    await expect(saveFreedomAssumptions(input)).rejects.toThrow(
      'planner.freedom.input: invalid input'
    );
    expect(fake.calls.from).toHaveLength(0);
  });
});

describe('saveDividendAllowance', () => {
  const ALLOWANCE = { spendThresholdPct: 30, spendSharePct: 60 };
  const ALLOWANCE_COLUMNS = {
    dividend_spend_threshold_pct: 30,
    dividend_spend_share_pct: 60,
  };

  it("updates only the two columns of the owner's row", async () => {
    await expect(saveDividendAllowance(ALLOWANCE)).resolves.toBe(true);
    expect(fake.calls.update).toEqual([ALLOWANCE_COLUMNS]);
    expect(fake.calls.insert).toHaveLength(0);
    expect(fake.calls.upsert).toHaveLength(0);
  });

  it('inserts a row with the defaults when there is none', async () => {
    setSupabase({ updateResult: notFound });
    await saveDividendAllowance(ALLOWANCE);
    expect(fake.calls.insert).toEqual([
      {
        id: expect.any(String),
        user_id: 'user-1',
        emergency_months: 3,
        war_chest_months: 9,
        tithe_enabled: true,
        tithe_pct: 10,
        allowance_enabled: false,
        allowance_pct: 5,
        ...ALLOWANCE_COLUMNS,
      },
    ]);
  });

  it('updates the row another save created first', async () => {
    setSupabase({
      updateResult: (call) => (call === 0 ? notFound() : found()),
      insertError: { code: '23505', message: 'duplicate' },
    });
    await expect(saveDividendAllowance(ALLOWANCE)).resolves.toBe(true);
    expect(fake.calls.update).toEqual([ALLOWANCE_COLUMNS, ALLOWANCE_COLUMNS]);
  });

  it('reports nothing stored while the columns are missing', async () => {
    setSupabase({
      updateResult: () => ({
        data: null,
        error: { code: '42703', message: 'column does not exist' },
      }),
    });
    await expect(saveDividendAllowance(ALLOWANCE)).resolves.toBe(false);
  });

  it('keeps database detail out of the error', async () => {
    setSupabase({
      updateResult: () => ({
        data: null,
        error: { code: '23514', message: 'violates check planner_settings' },
      }),
    });
    await expect(saveDividendAllowance(ALLOWANCE)).rejects.toThrow(
      'planner write failed'
    );
  });

  it.each([
    ['there is no session', 'user', 'Unauthorized'],
    ['the vault is locked', 'dek', 'Vault is locked'],
  ] as const)('touches nothing when %s', async (_name, missing, message) => {
    session[missing] = null;
    await expect(saveDividendAllowance(ALLOWANCE)).rejects.toThrow(message);
    expect(fake.calls.from).toHaveLength(0);
  });

  it.each([
    { ...ALLOWANCE, spendThresholdPct: 101 },
    { ...ALLOWANCE, spendSharePct: -1 },
    { spendThresholdPct: 30 } as typeof ALLOWANCE,
  ])('rejects invalid input %o', async (input) => {
    await expect(saveDividendAllowance(input)).rejects.toThrow(
      'planner.dividend.input: invalid input'
    );
    expect(fake.calls.from).toHaveLength(0);
  });
});

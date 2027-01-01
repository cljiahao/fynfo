import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  makeFakeSupabase,
  type FakeSupabaseOptions,
} from '../../helpers/fake-supabase';

const USER_ID = 'user-1';

let supabase: ReturnType<typeof makeFakeSupabase>['client'];

vi.mock('@/lib/action-guard', () => ({
  requireDbContext: async () => ({ userId: USER_ID, supabase }),
}));

function setSupabase(opts: FakeSupabaseOptions = {}) {
  const fake = makeFakeSupabase(opts);
  supabase = fake.client;
  return fake;
}

beforeEach(() => {
  setSupabase();
});

const VALID_SETTINGS = {
  emergencyMonths: 6,
  warChestMonths: 12,
  titheEnabled: true,
  tithePct: 10,
  allowanceEnabled: false,
  allowancePct: 0,
  householdHorizonMonths: 24,
};

describe('planner-actions — getPlannerSettings', () => {
  it('maps snake_case columns to the camelCase shape', async () => {
    setSupabase({
      selectData: {
        emergency_months: 6,
        war_chest_months: 12,
        tithe_enabled: true,
        tithe_pct: 10,
        allowance_enabled: false,
        allowance_pct: 0,
      },
    });
    const { getPlannerSettings } =
      await import('@/features/assets/actions/planner-actions');
    expect(await getPlannerSettings()).toEqual({
      ...VALID_SETTINGS,
      expenseBufferPct: 0,
    });
  });

  it('maps the stored expense buffer', async () => {
    setSupabase({
      selectData: {
        emergency_months: 6,
        war_chest_months: 12,
        tithe_enabled: true,
        tithe_pct: 10,
        allowance_enabled: false,
        allowance_pct: 0,
        expense_buffer_pct: '12.5',
      },
    });
    const { getPlannerSettings } =
      await import('@/features/assets/actions/planner-actions');
    expect((await getPlannerSettings())?.expenseBufferPct).toBe(12.5);
  });

  it('returns null when the row is missing', async () => {
    setSupabase({ selectData: null });
    const { getPlannerSettings } =
      await import('@/features/assets/actions/planner-actions');
    expect(await getPlannerSettings()).toBeNull();
  });

  it('rejects a failed read opaquely instead of loading default settings', async () => {
    setSupabase({
      selectError: { message: 'permission denied for table planner_settings' },
    });
    const { getPlannerSettings } =
      await import('@/features/assets/actions/planner-actions');
    await expect(getPlannerSettings()).rejects.toThrow('planner read failed');
  });
});

describe('planner-actions — upsertPlannerSettings', () => {
  it('writes mapped columns on valid input', async () => {
    const fake = setSupabase();
    const { upsertPlannerSettings } =
      await import('@/features/assets/actions/planner-actions');
    await upsertPlannerSettings(VALID_SETTINGS);

    expect(fake.calls.from).toContain('planner_settings');
    const row = fake.calls.upsert[0] as Record<string, unknown>;
    expect(row.user_id).toBe(USER_ID);
    expect(row.emergency_months).toBe(6);
    expect(row.war_chest_months).toBe(12);
    expect(row.tithe_enabled).toBe(true);
    expect(row.tithe_pct).toBe(10);
    expect(row.allowance_enabled).toBe(false);
    expect(typeof row.updated_at).toBe('string');
  });

  it('rejects invalid input before any DB call', async () => {
    const fake = setSupabase();
    const { upsertPlannerSettings } =
      await import('@/features/assets/actions/planner-actions');
    await expect(
      upsertPlannerSettings({ ...VALID_SETTINGS, tithePct: 150 })
    ).rejects.toThrow();
    expect(fake.calls.upsert).toHaveLength(0);
  });

  it('surfaces an opaque error on a write failure', async () => {
    setSupabase({ upsertError: { message: 'deadlock detected' } });
    const { upsertPlannerSettings } =
      await import('@/features/assets/actions/planner-actions');
    await expect(upsertPlannerSettings(VALID_SETTINGS)).rejects.toThrow(
      'planner write failed'
    );
  });

  it('writes the household horizon when given and omits it otherwise', async () => {
    const fake = setSupabase();
    const { upsertPlannerSettings } =
      await import('@/features/assets/actions/planner-actions');
    await upsertPlannerSettings({
      ...VALID_SETTINGS,
      householdHorizonMonths: 36,
    });
    const { householdHorizonMonths: omitted, ...withoutHorizon } =
      VALID_SETTINGS;
    expect(omitted).toBe(24);
    await upsertPlannerSettings(withoutHorizon);

    const [first, second] = fake.calls.upsert as Record<string, unknown>[];
    expect(first.household_horizon_months).toBe(36);
    expect('household_horizon_months' in second).toBe(false);
  });

  it('leaves the stored dividend settings alone when both are omitted', async () => {
    const fake = setSupabase();
    const { upsertPlannerSettings } =
      await import('@/features/assets/actions/planner-actions');
    await upsertPlannerSettings(VALID_SETTINGS);
    expect(fake.calls.upsert[0]).not.toHaveProperty(
      'dividend_spend_threshold_pct'
    );
    expect(fake.calls.upsert[0]).not.toHaveProperty('dividend_spend_share_pct');
  });

  it('writes the expense buffer only when given', async () => {
    const fake = setSupabase();
    const { upsertPlannerSettings } =
      await import('@/features/assets/actions/planner-actions');
    await upsertPlannerSettings({ ...VALID_SETTINGS, expenseBufferPct: 15 });
    await upsertPlannerSettings(VALID_SETTINGS);
    const [first, second] = fake.calls.upsert as Record<string, unknown>[];
    expect(first.expense_buffer_pct).toBe(15);
    expect('expense_buffer_pct' in second).toBe(false);
  });

  it.each([-1, 101])('rejects expense buffer %s', async (pct) => {
    const fake = setSupabase();
    const { upsertPlannerSettings } =
      await import('@/features/assets/actions/planner-actions');
    await expect(
      upsertPlannerSettings({ ...VALID_SETTINGS, expenseBufferPct: pct })
    ).rejects.toThrow();
    expect(fake.calls.upsert).toHaveLength(0);
  });

  it.each([0, 121, 12.5])('rejects horizon %s', async (months) => {
    const fake = setSupabase();
    const { upsertPlannerSettings } =
      await import('@/features/assets/actions/planner-actions');
    await expect(
      upsertPlannerSettings({
        ...VALID_SETTINGS,
        householdHorizonMonths: months,
      })
    ).rejects.toThrow();
    expect(fake.calls.upsert).toHaveLength(0);
  });

  it.each([1, 120])('accepts horizon bound %s', async (months) => {
    const fake = setSupabase();
    const { upsertPlannerSettings } =
      await import('@/features/assets/actions/planner-actions');
    await upsertPlannerSettings({
      ...VALID_SETTINGS,
      householdHorizonMonths: months,
    });
    expect(fake.calls.upsert).toHaveLength(1);
  });
});

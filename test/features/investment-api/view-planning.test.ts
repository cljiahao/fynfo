import { derivePersonalSurplus } from '@/features/assets';
import type { HouseholdPlanInput } from '@/features/household';
import {
  PLANNING_MAX_GOALS,
  buildCpf,
  buildGoals,
  buildPlanningView,
  buildReserves,
  planningViewSchema,
} from '@/features/investment-api/lib/view-planning';
import { describe, expect, it } from 'vitest';

const NOW = new Date('2026-12-12T08:00:00Z');

const snapshots = [
  { id: '2026-10', entries: [] },
  {
    id: '2026-11',
    entries: [
      { category: 'savings' as const, account: 'Bank', amount: 30_000 },
      { category: 'bonds' as const, account: 'SSB', amount: 20_000 },
      { category: 'pension' as const, account: 'OA', amount: 60_000 },
      { category: 'pension' as const, account: 'CPF SA', amount: 40_000 },
      { category: 'pension' as const, account: 'MA', amount: 30_000 },
      { category: 'pension' as const, account: 'SRS', amount: 15_300 },
    ],
  },
];

function goal(over: Partial<HouseholdPlanInput['goals'][number]> = {}) {
  return {
    id: 'g1',
    name: 'Wedding',
    targetDate: '2027-06-01',
    createdAt: '2026-01-01T00:00:00Z',
    targetAmount: 40_000,
    contributed: 10_000,
    remaining: 30_000,
    share: 0.5,
    items: [],
    ...over,
  };
}

function household(goals: HouseholdPlanInput['goals']): HouseholdPlanInput {
  return {
    state: 'ready',
    isDefaultSplit: true,
    callerShares: { default: 0.5 },
    goals,
    budgets: [],
  };
}

describe('buildCpf', () => {
  it('sums the latest snapshot per account with its month', () => {
    expect(buildCpf(snapshots)).toEqual({
      oa: 60_000,
      sa: 40_000,
      ma: 30_000,
      ra: 0,
      srs: 15_300,
      as_of: '2026-11',
    });
  });

  it('is null with no snapshot, no pension rows, or any unmapped account', () => {
    expect(buildCpf([])).toBeNull();
    expect(buildCpf([{ id: '2026-11', entries: [] }])).toBeNull();
    expect(
      buildCpf([
        {
          id: '2026-11',
          entries: [
            { category: 'pension', account: 'OA', amount: 1 },
            { category: 'pension', account: 'Other', amount: 1 },
          ],
        },
      ])
    ).toBeNull();
  });
});

describe('buildReserves', () => {
  it('uses the same targets as the summary surplus', () => {
    const input = {
      snapshots,
      settings: { emergencyMonths: 6, warChestMonths: 12 },
      averageExpense: 2_400,
      override: null,
    };
    const reserves = buildReserves(input);
    expect(reserves).toEqual({
      emergency_target: 15_000,
      emergency_months: 6,
      war_chest_target: 29_000,
      war_chest_months: 12,
      savings: 30_000,
      bonds: 20_000,
    });
    expect(derivePersonalSurplus(input)).toBe(
      Math.max(
        0,
        30_000 +
          20_000 -
          reserves!.emergency_target -
          reserves!.war_chest_target
      )
    );
  });

  it('is null without a snapshot', () => {
    expect(
      buildReserves({ snapshots: [], averageExpense: 1, override: null })
    ).toBeNull();
  });
});

describe('buildGoals', () => {
  it('publishes only goals this member shares, clamped and dated', () => {
    expect(
      buildGoals(
        household([
          goal(),
          goal({ id: 'g2', name: 'Not mine', share: 0 }),
          goal({
            id: 'g3',
            name: 'Reno',
            targetDate: null,
            remaining: -5,
            share: 1,
          }),
        ])
      )
    ).toEqual([
      {
        name: 'Wedding',
        target: 40_000,
        contributed: 10_000,
        remaining: 30_000,
        own_share: 0.5,
        target_date: '2027-06-01',
      },
      {
        name: 'Reno',
        target: 40_000,
        contributed: 10_000,
        remaining: 0,
        own_share: 1,
        target_date: null,
      },
    ]);
  });

  it('is [] for a household with no goals and null when unknown or too many', () => {
    expect(buildGoals(household([]))).toEqual([]);
    expect(buildGoals({ ...household([goal()]), state: 'locked' })).toBeNull();
    expect(buildGoals({ ...household([goal()]), state: 'none' })).toBeNull();
    const many = Array.from({ length: PLANNING_MAX_GOALS + 1 }, (_, i) =>
      goal({ id: `g${i}` })
    );
    expect(buildGoals(household(many))).toBeNull();
  });
});

describe('buildPlanningView', () => {
  it('builds every key from complete inputs and passes the schema', () => {
    const view = buildPlanningView({
      now: NOW,
      snapshots,
      reserves: {
        snapshots,
        settings: null,
        averageExpense: 2_000,
        override: null,
      },
      household: household([goal()]),
      birthYear: 1995,
    });
    expect(view).not.toBeNull();
    expect(planningViewSchema.parse(view)).toEqual(view);
    expect(Object.keys(view!).sort()).toEqual([
      'as_of',
      'birth_year',
      'cpf',
      'goals',
      'reserves',
      'v',
    ]);
    expect(view!.as_of).toBe('2026-12-12');
  });

  it('leaves out each unknown key rather than sending zeros', () => {
    const view = buildPlanningView({ now: NOW, birthYear: 1990 });
    expect(view).toEqual({ v: 1, as_of: '2026-12-12', birth_year: 1990 });
  });

  it('is null when nothing is known, so an empty view never replaces a full one', () => {
    expect(buildPlanningView({ now: NOW })).toBeNull();
    expect(
      buildPlanningView({ now: NOW, snapshots: [], birthYear: null })
    ).toBeNull();
  });
});

describe('planningViewSchema', () => {
  it('rejects unknown keys, negative money and bad dates', () => {
    const base = { v: 1, as_of: '2026-12-12' };
    expect(planningViewSchema.safeParse({ ...base, extra: 1 }).success).toBe(
      false
    );
    expect(
      planningViewSchema.safeParse({
        ...base,
        cpf: { oa: -1, sa: 0, ma: 0, ra: 0, srs: 0, as_of: '2026-11' },
      }).success
    ).toBe(false);
    expect(
      planningViewSchema.safeParse({
        ...base,
        cpf: { oa: 0, sa: 0, ma: 0, ra: 0, srs: 0, as_of: '2026-13' },
      }).success
    ).toBe(false);
  });
});

import type { PlannerValues } from '@/features/assets';
import { plannerFormSettings } from '@/features/assets/lib/planner-figures';
import { buildPlannerValues } from '@/features/assets/lib/planner-values';
import { calcRecentAvgExpense } from '@/features/assets/lib/salary-plan';
import type { HouseholdPlanInput } from '@/features/household';
import { describe, expect, it } from 'vitest';

// The expected objects are the values the planner published for these exact
// inputs before the derivation moved into buildPlannerValues.
const NOW = new Date('2026-12-15T12:00:00.000Z');

const SETTINGS = plannerFormSettings({
  emergencyMonths: 6,
  warChestMonths: 3,
  titheEnabled: true,
  tithePct: 10,
  allowanceEnabled: false,
  allowancePct: 5,
  expenseBufferPct: 5,
});

const expense = (id: number, month: string, amount: number) => ({
  id: `e${id}`,
  date: `${month}-10T12:00:00.000Z`,
  type: 'food_drink' as const,
  item: 'x',
  info: '',
  amount,
  splitType: 'self' as const,
  splits: [],
});
const EXPENSES = [
  expense(1, '2026-12', 1500),
  expense(2, '2026-11', 1200),
  expense(3, '2026-10', 1000),
  expense(4, '2026-09', 900),
  expense(5, '2026-08', 1100),
  expense(6, '2026-07', 1000),
];

const FULL = {
  entries: [
    { category: 'savings' as const, account: 'a', amount: 20000 },
    { category: 'bonds' as const, account: 'b', amount: 5000 },
    { category: 'stocks' as const, account: 'c', amount: 50000 },
  ],
};
const LOW = {
  entries: [{ category: 'savings' as const, account: 'a', amount: 2000 }],
};

const HOUSEHOLD: HouseholdPlanInput = {
  state: 'ready',
  isDefaultSplit: false,
  callerShares: { default: 0.5 },
  goals: [
    {
      id: 'g1',
      name: 'Holiday',
      targetDate: '2027-06-15T00:00:00.000Z',
      createdAt: '2026-10-01T00:00:00.000Z',
      targetAmount: 6000,
      contributed: 0,
      remaining: 6000,
      share: 1,
      items: [],
    },
    {
      id: 'g2',
      name: 'Car',
      targetDate: '2028-03-15T00:00:00.000Z',
      createdAt: '2026-10-01T00:00:00.000Z',
      targetAmount: 12000,
      contributed: 1000,
      remaining: 11000,
      share: 0.5,
      items: [],
    },
  ],
  budgets: [{ id: 'b1', monthlyAmount: 500, share: 0.5 }],
};

function build(
  over: {
    salary?: number;
    override?: number | null;
    snapshot?: typeof FULL | null;
    household?: HouseholdPlanInput | null;
  } = {}
): PlannerValues {
  const recentAvg = calcRecentAvgExpense(EXPENSES, NOW, 12);
  const override = over.override ?? null;
  return buildPlannerValues({
    salary: over.salary ?? 6000,
    expenses: override ?? Math.round(recentAvg.average),
    settings: SETTINGS,
    snapshot: over.snapshot === null ? undefined : (over.snapshot ?? FULL),
    household: over.household === undefined ? HOUSEHOLD : over.household,
    recentAvg,
    recentShort: calcRecentAvgExpense(EXPENSES, NOW, 3),
    expensesOverride: override,
    now: NOW,
  }).values;
}

describe('buildPlannerValues', () => {
  it('builds from no snapshot as the planner did for an account without snapshots', () => {
    expect(build({ snapshot: null })).toEqual({
      investmentAmount: 515.7777777777778,
      emergencyFundGoal: 7000,
      warChestGoal: 4000,
      householdEarmark: 0,
      expenses: 1040,
      savingsAmt: 1222.222222222222,
      netAfterCpf: 4800,
      bufferAmt: 52,
      budgetsMonthly: 250,
      goalsMonthly: 1000,
      householdGoalsMonthlyByYear: [805.5555555555557, 152.77777777777777],
      householdGoalEnds: [
        {
          goalId: 'g1',
          name: 'Holiday',
          endMonth: '2027-06',
          extraInvesting: 1000,
        },
        {
          goalId: 'g2',
          name: 'Car',
          endMonth: '2028-03',
          extraInvesting: 366.6666666666667,
        },
      ],
      householdIncluded: true,
      expenseDriftPct: -0.6410256410256483,
      expenseBasis: 'avg12',
      safetyRelease: { monthly: 1222.222222222222, fromMonth: 10 },
    });
  });

  it('matches the published values with a household that absorbs the goals', () => {
    expect(build()).toEqual({
      investmentAmount: 2737.9999999999995,
      emergencyFundGoal: 7000,
      warChestGoal: 4000,
      householdEarmark: 11500,
      expenses: 1040,
      savingsAmt: 0,
      netAfterCpf: 4800,
      bufferAmt: 52,
      budgetsMonthly: 250,
      goalsMonthly: 0,
      householdGoalsMonthlyByYear: [],
      householdGoalEnds: [],
      householdIncluded: true,
      expenseDriftPct: -0.6410256410256483,
      expenseBasis: 'avg12',
      safetyRelease: null,
    });
  });

  it('matches the published values without a household', () => {
    expect(build({ household: null })).toEqual({
      investmentAmount: 2987.9999999999995,
      emergencyFundGoal: 7000,
      warChestGoal: 4000,
      householdEarmark: 0,
      expenses: 1040,
      savingsAmt: 0,
      netAfterCpf: 4800,
      bufferAmt: 52,
      budgetsMonthly: 0,
      goalsMonthly: 0,
      householdGoalsMonthlyByYear: [],
      householdGoalEnds: [],
      householdIncluded: false,
      expenseDriftPct: -0.6410256410256483,
      expenseBasis: 'avg12',
      safetyRelease: null,
    });
  });

  it('lists goal ends soonest first and releases safety savings when savings are spare', () => {
    const values = build({ snapshot: LOW });
    expect(values).toEqual({
      investmentAmount: 737.9999999999999,
      emergencyFundGoal: 7000,
      warChestGoal: 4000,
      householdEarmark: 0,
      expenses: 1040,
      savingsAmt: 1000,
      netAfterCpf: 4800,
      bufferAmt: 52,
      budgetsMonthly: 250,
      goalsMonthly: 1000,
      householdGoalsMonthlyByYear: [805.5555555555557, 152.77777777777777],
      householdGoalEnds: [
        {
          goalId: 'g1',
          name: 'Holiday',
          endMonth: '2027-06',
          extraInvesting: 1000,
        },
        {
          goalId: 'g2',
          name: 'Car',
          endMonth: '2028-03',
          extraInvesting: 366.6666666666667,
        },
      ],
      householdIncluded: true,
      expenseDriftPct: -0.6410256410256483,
      expenseBasis: 'avg12',
      safetyRelease: {
        monthly: 1000,
        fromMonth: 10,
      },
    });
    expect(values.householdGoalEnds.map((end) => end.endMonth)).toEqual([
      '2027-06',
      '2028-03',
    ]);
  });

  it('releases an exact ninth after nine months, not ten', () => {
    // 4800 * ((3000 / 9) / 4800) divides 3000 as 9.000000000000002 times.
    const values = buildPlannerValues({
      salary: 6000,
      expenses: 2000,
      settings: plannerFormSettings({
        emergencyMonths: 3,
        warChestMonths: 9,
        titheEnabled: true,
        tithePct: 10,
        allowanceEnabled: false,
        allowancePct: 5,
      }),
      snapshot: {
        entries: [{ category: 'savings', account: 'a', amount: 21000 }],
      },
      household: null,
      recentAvg: calcRecentAvgExpense(EXPENSES, NOW, 12),
      recentShort: calcRecentAvgExpense(EXPENSES, NOW, 3),
      expensesOverride: 2000,
      now: NOW,
    }).values;
    expect(values.netAfterCpf).toBe(4800);
    expect(values.safetyRelease?.fromMonth).toBe(10);
  });

  it('has no safety release when no savings are set aside', () => {
    expect(build().savingsAmt).toBe(0);
    expect(build().safetyRelease).toBeNull();
  });

  it('uses the owner expenses over the average and measures drift against them', () => {
    expect(build({ override: 800 })).toEqual({
      investmentAmount: 2990.0000000000005,
      emergencyFundGoal: 5000,
      warChestGoal: 3000,
      householdEarmark: 11500,
      expenses: 800,
      savingsAmt: 0,
      netAfterCpf: 4800,
      bufferAmt: 40,
      budgetsMonthly: 250,
      goalsMonthly: 0,
      householdGoalsMonthlyByYear: [],
      householdGoalEnds: [],
      householdIncluded: true,
      expenseDriftPct: 30,
      expenseBasis: 'own',
      safetyRelease: null,
    });
  });

  it('keeps a 3-month basis apart from an own figure', () => {
    const recentAvg = calcRecentAvgExpense(EXPENSES, NOW, 12);
    const { values } = buildPlannerValues({
      salary: 6000,
      expenses: 800,
      settings: SETTINGS,
      snapshot: FULL,
      household: null,
      recentAvg,
      recentShort: calcRecentAvgExpense(EXPENSES, NOW, 3),
      expensesOverride: 800,
      expenseBasis: 'avg3',
      now: NOW,
    });
    expect(values.expenseBasis).toBe('avg3');
    expect(values.expenseDriftPct).toBe(30);
  });

  it('plans from zero when there is no salary', () => {
    expect(build({ salary: 0, household: null })).toEqual({
      investmentAmount: 0,
      emergencyFundGoal: 7000,
      warChestGoal: 4000,
      householdEarmark: 0,
      expenses: 1040,
      savingsAmt: 0,
      netAfterCpf: 0,
      bufferAmt: 52,
      budgetsMonthly: 0,
      goalsMonthly: 0,
      householdGoalsMonthlyByYear: [],
      householdGoalEnds: [],
      householdIncluded: false,
      expenseDriftPct: -0.6410256410256483,
      expenseBasis: 'avg12',
      safetyRelease: null,
    });
  });
});

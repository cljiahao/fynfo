import { buildFreedomInput } from '@/features/assets/hooks/use-freedom-inputs';
import { projectFreedom } from '@/features/assets/lib/freedom-projection';
import {
  DEFAULT_PLANNER_SETTINGS,
  plannerFormSettings,
} from '@/features/assets/lib/planner-figures';
import { buildPlannerValues } from '@/features/assets/lib/planner-values';
import {
  safetyReleaseFor,
  scenarioPlan,
  whatIfFreedomInput,
} from '@/features/assets/lib/scenario-plan';
import type { ScenarioPayload } from '@/features/assets/types';
import type { HouseholdPlanInput } from '@/features/household';
import { describe, expect, it } from 'vitest';

const NOW = new Date(2027, 0, 2, 12);
const ZERO = { average: 0, monthsUsed: 0, monthsWithSpend: 0 };
const SNAPSHOT = {
  id: '2026-12',
  entries: [
    { category: 'savings' as const, account: 'a', amount: 4000 },
    { category: 'bonds' as const, account: 'b', amount: 1000 },
    { category: 'stocks' as const, account: 'c', amount: 100_000 },
  ],
};
const HOUSEHOLD: HouseholdPlanInput = {
  state: 'ready',
  isDefaultSplit: false,
  callerShares: { default: 0.5 },
  goals: [
    {
      id: 'g1',
      name: 'Holiday',
      targetDate: '2027-11-15T00:00:00.000Z',
      createdAt: '2026-10-01T00:00:00.000Z',
      targetAmount: 7000,
      contributed: 0,
      remaining: 7000,
      share: 1,
      items: [],
    },
  ],
  budgets: [{ id: 'b1', monthlyAmount: 500, share: 0.5 }],
};

function live() {
  const settings = plannerFormSettings(DEFAULT_PLANNER_SETTINGS);
  const planner = buildPlannerValues({
    salary: 8000,
    expenses: 3000.5,
    settings,
    snapshot: SNAPSHOT,
    household: HOUSEHOLD,
    recentAvg: ZERO,
    recentShort: ZERO,
    expensesOverride: null,
    now: NOW,
  }).values;
  const input = buildFreedomInput({
    planner,
    snapshot: SNAPSHOT,
    assumptions: {
      realReturnPct: 4,
      withdrawalRatePct: 3.5,
      targetYear: null,
    },
    dividendAvgMonthly: 100,
    now: NOW,
  });
  const { insurancePct, ...rest } = settings;
  const scenario: ScenarioPayload = {
    schemaVersion: 1,
    name: 'n',
    model: 'allocation-cpf-v2',
    currency: 'SGD',
    capturedAt: NOW.toISOString(),
    inputs: {
      ...rest,
      insurancePctInput: insurancePct,
      salary: 8000,
      expenses: 3000.5,
      currentSavings: 4000,
      currentBonds: 1000,
    },
  };
  const basis = {
    input,
    goalsMonthly: planner.goalsMonthly,
    budgetsMonthly: planner.budgetsMonthly,
    householdIncluded: true,
  };
  return { basis, scenario };
}

describe('whatIfFreedomInput', () => {
  it('equals the live input when nothing is edited', () => {
    const { basis, scenario } = live();
    expect(basis.goalsMonthly).toBeGreaterThan(0);
    expect(basis.budgetsMonthly).toBeGreaterThan(0);
    expect(basis.input.safetyRelease).not.toBeNull();
    expect(whatIfFreedomInput(basis, scenario)).toEqual(basis.input);
  });

  it("uses today's household whatever amount the scenario captured", () => {
    const { basis, scenario } = live();
    for (const householdMonthlyDeduction of [undefined, 0, 5000]) {
      expect(
        whatIfFreedomInput(basis, {
          ...scenario,
          inputs: { ...scenario.inputs, householdMonthlyDeduction },
        })
      ).toEqual(basis.input);
    }
  });

  it('pushes the date later when expenses rise', () => {
    const { basis, scenario } = live();
    const raised = whatIfFreedomInput(basis, {
      ...scenario,
      inputs: { ...scenario.inputs, expenses: 3600 },
    });
    expect(projectFreedom(raised).base.months).toBeGreaterThan(
      projectFreedom(basis.input).base.months ?? Infinity
    );
  });

  it('keeps the flat-CPF rules and money figures of a v1 scenario', () => {
    const { basis, scenario } = live();
    const v1: ScenarioPayload = {
      ...scenario,
      model: 'allocation-flat-cpf-v1',
      inputs: { ...scenario.inputs, expenseBufferPct: 10 },
    };
    const stored = scenarioPlan(v1);
    expect(stored.netAfterCpf).toBe(6400);
    expect(stored.bufferAmt).toBe(0);
    expect(stored.householdAmt).toBe(0);
    const today = scenarioPlan({
      ...v1,
      inputs: {
        ...v1.inputs,
        householdMonthlyDeduction: basis.goalsMonthly + basis.budgetsMonthly,
      },
    });
    expect(whatIfFreedomInput(basis, v1)).toMatchObject({
      annualCost: 12 * (3000.5 + basis.budgetsMonthly),
      netMonthlyIncome: 6400,
      monthlyInvesting: today.investmentAmt,
    });
  });
});

describe('safetyReleaseFor', () => {
  it('is null when nothing goes to safety savings', () => {
    expect(
      safetyReleaseFor({ savingsAmt: 0, goalsNeeded: 10, goalsFunded: 0 })
    ).toBeNull();
  });

  it('releases the month after the goals are funded', () => {
    expect(
      safetyReleaseFor({ savingsAmt: 100, goalsNeeded: 900, goalsFunded: 0 })
    ).toEqual({ monthly: 100, fromMonth: 10 });
  });
});

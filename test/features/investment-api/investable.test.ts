import { computeInvestmentBreakdown } from '@/features/assets/lib/investment-math';
import { computePlannerFigures } from '@/features/assets/lib/planner-figures';
import { computeSalaryPlan } from '@/features/assets/lib/salary-plan';
import { toInvestable } from '@/features/investment-api/lib/investable';
import { describe, expect, it } from 'vitest';

const snapshot = {
  entries: [
    { category: 'savings' as const, account: 'Bank', amount: 60_000 },
    { category: 'bonds' as const, account: 'SSB', amount: 30_000 },
  ],
};
const now = new Date('2026-11-15T00:00:00Z');
const settings = {
  emergencyMonths: 3,
  warChestMonths: 9,
  titheEnabled: false,
  tithePctInput: 0,
  allowanceEnabled: false,
  allowancePctInput: 0,
  expenseBufferPct: 0,
  insurancePct: 5,
};

describe('toInvestable', () => {
  it('equals the planner breakdown for the same inputs, RSP excluded', () => {
    const figures = computePlannerFigures({
      salary: 8000,
      expenses: 2500,
      settings,
      snapshot,
      household: null,
      now,
    });
    const breakdown = computeInvestmentBreakdown({
      investmentAmount: figures.plan.investmentAmt,
      ratios: { rsp: 30, us: 20, sg: 50 },
      cashAlloc: { sg: 60, us: 40 },
      savings: 60_000,
      bonds: 30_000,
      emergencyFundGoal: figures.plan.emergencyFundGoal,
      warChestGoal: figures.plan.warChestGoal,
      householdEarmark: figures.householdEarmark,
      sgEquity: 1000,
      usEquity: 500,
      sgSpent: 300,
      usSpent: 100,
    });
    expect(figures.plan.investmentAmt).toBeGreaterThan(0);
    expect(toInvestable(breakdown.budgets)).toEqual({
      sg: {
        quarterly: breakdown.sgQuarterly,
        quarter_remaining: Math.max(breakdown.sgQuarterly - 300, 0),
        deployable_cash: breakdown.sgCash,
      },
      us: {
        quarterly: breakdown.usQuarterly,
        quarter_remaining: Math.max(breakdown.usQuarterly - 100, 0),
        deployable_cash: breakdown.usCash,
      },
    });
    // Only the SG and US shares of the monthly amount are published.
    expect(breakdown.sgQuarterly + breakdown.usQuarterly).toBeLessThanOrEqual(
      figures.plan.investmentAmt * 3 * 0.7
    );
  });

  it('is null without budgets or with unusable figures', () => {
    expect(toInvestable(null)).toBeNull();
    const base = computeInvestmentBreakdown({
      investmentAmount: 1000,
      ratios: { rsp: 30, us: 20, sg: 50 },
      cashAlloc: { sg: 60, us: 40 },
      savings: 0,
      bonds: 0,
      emergencyFundGoal: 0,
      warChestGoal: 0,
      sgEquity: 0,
      usEquity: 0,
      sgSpent: 0,
      usSpent: 0,
    }).budgets;
    expect(toInvestable(base)).not.toBeNull();
    expect(toInvestable({ ...base, us: { ...base.us, quarterly: NaN } })).toBe(
      null
    );
    expect(
      toInvestable({ ...base, sg: { ...base.sg, deployableCash: -1 } })
    ).toBe(null);
  });
});

describe('computePlannerFigures', () => {
  it('matches the salary plan the planner screen computes', () => {
    const figures = computePlannerFigures({
      salary: 8000,
      expenses: 2500,
      settings,
      snapshot,
      household: null,
      now,
    });
    const plan = computeSalaryPlan({
      salary: 8000,
      expenses: 2500,
      emergencyMonths: 3,
      warChestMonths: 9,
      titheEnabled: false,
      tithePctInput: 0,
      allowanceEnabled: false,
      allowancePctInput: 0,
      currentSavings: 60_000,
      currentBonds: 30_000,
      expenseBufferPct: 0,
      insurancePctInput: 5,
      householdMonthlyDeduction: 0,
      employeeCpfMonthly: figures.plan.netAfterCpf
        ? 8000 - figures.plan.netAfterCpf
        : undefined,
    });
    expect(figures.plan.investmentAmt).toBe(plan.investmentAmt);
    expect(figures.householdEarmark).toBe(0);
  });
});

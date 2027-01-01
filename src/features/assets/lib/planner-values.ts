import {
  householdGoalsSeries,
  type HouseholdPlan,
  type HouseholdPlanInput,
} from '@/features/household';
import { computeExpenseDriftPct } from '../hooks/use-freedom-inputs';
import type { SnapshotData } from '../types';
import type { FreedomGoalEnd } from './freedom-projection';
import type { ExpensesBasis } from './planner-expenses';
import {
  computePlannerFigures,
  type PlannerFigures,
  type PlannerFiguresInput,
} from './planner-figures';
import type { RecentAvgExpense } from './salary-plan';

export interface PlannerValues {
  investmentAmount: number;
  emergencyFundGoal: number;
  warChestGoal: number;
  /** Spare savings the household plan already counts on; not deployable. */
  householdEarmark: number;
  expenses: number;
  savingsAmt: number;
  netAfterCpf: number;
  bufferAmt: number;
  /** Household budgets per month; 0 when the household is unavailable. */
  budgetsMonthly: number;
  /** Household goal set-aside per month today; 0 when the household is unavailable. */
  goalsMonthly: number;
  /** Average monthly goal set-aside per future year; empty when unavailable. */
  householdGoalsMonthlyByYear: number[];
  /** Goals with a scheduled end, soonest first; names are not masked. */
  householdGoalEnds: FreedomGoalEnd[];
  householdIncluded: boolean;
  expenseDriftPct: number | null;
  /** What `expenses` is; unless 'avg12', the drift percent is measured against it. */
  expenseBasis: ExpensesBasis;
  /** Safety savings that join investing once the safety goals are funded. */
  safetyRelease: { monthly: number; fromMonth: number } | null;
}

export const EMPTY_PLANNER_VALUES: PlannerValues = {
  investmentAmount: 0,
  emergencyFundGoal: 0,
  warChestGoal: 0,
  householdEarmark: 0,
  expenses: 0,
  savingsAmt: 0,
  netAfterCpf: 0,
  bufferAmt: 0,
  budgetsMonthly: 0,
  goalsMonthly: 0,
  householdGoalsMonthlyByYear: [],
  householdGoalEnds: [],
  householdIncluded: false,
  expenseDriftPct: null,
  expenseBasis: 'avg12',
  safetyRelease: null,
};

export function goalEnds(
  input: HouseholdPlanInput,
  plan: HouseholdPlan
): FreedomGoalEnd[] {
  const names = new Map(input.goals.map((goal) => [goal.id, goal.name]));
  const monthly = new Map(plan.perGoal.map((g) => [g.goalId, g.monthly]));
  const lastDate = new Map<string, string>();
  for (const entry of plan.schedule) {
    const seen = lastDate.get(entry.goalId);
    if (seen === undefined || entry.date > seen) {
      lastDate.set(entry.goalId, entry.date);
    }
  }
  return [...lastDate.entries()]
    .map(([goalId, date]) => ({
      goalId,
      name: names.get(goalId) ?? '',
      endMonth: date.slice(0, 7),
      extraInvesting: monthly.get(goalId) ?? 0,
    }))
    .sort((a, b) => a.endMonth.localeCompare(b.endMonth));
}

export interface BuildPlannerValuesArgs {
  salary: number;
  /** Monthly expenses: the resolved per-browser choice. */
  expenses: number;
  settings: PlannerFiguresInput['settings'];
  snapshot?: Pick<SnapshotData, 'entries'>;
  /** Ready household input, or null when the household is unavailable. */
  household: HouseholdPlanInput | null;
  recentAvg: RecentAvgExpense;
  recentShort: RecentAvgExpense;
  expensesOverride: number | null;
  /** Needed only to tell a 3-month average from an own figure. */
  expenseBasis?: ExpensesBasis;
  now: Date;
}

export interface BuiltPlannerValues extends PlannerFigures {
  values: PlannerValues;
}

/**
 * The one derivation of the planner's published figures, shared by the visible
 * planner (from its live form state) and the headless Home hook (from saved
 * settings). Arrays are returned as built; callers stabilize them.
 */
export function buildPlannerValues(
  args: BuildPlannerValuesArgs
): BuiltPlannerValues {
  const { expenses, household, recentAvg, recentShort, expensesOverride, now } =
    args;
  const figures = computePlannerFigures({
    salary: args.salary,
    expenses,
    settings: args.settings,
    snapshot: args.snapshot,
    household,
    now,
  });
  const { plan, householdPlan, householdEarmark } = figures;
  const { savingsAmt } = plan;

  const values: PlannerValues = {
    investmentAmount: plan.investmentAmt,
    emergencyFundGoal: plan.emergencyFundGoal,
    warChestGoal: plan.warChestGoal,
    householdEarmark,
    expenses,
    savingsAmt,
    netAfterCpf: plan.netAfterCpf,
    bufferAmt: plan.bufferAmt,
    budgetsMonthly: householdPlan?.budgetsMonthly ?? 0,
    goalsMonthly: householdPlan?.goalsMonthly ?? 0,
    householdGoalsMonthlyByYear: householdPlan
      ? householdGoalsSeries(householdPlan, now).byYear
      : [],
    householdGoalEnds:
      household && householdPlan ? goalEnds(household, householdPlan) : [],
    householdIncluded: household !== null,
    expenseDriftPct: computeExpenseDriftPct({
      override: expensesOverride,
      recentAvg,
      recentShort,
    }),
    expenseBasis:
      args.expenseBasis ?? (expensesOverride === null ? 'avg12' : 'own'),
    safetyRelease:
      savingsAmt > 0
        ? {
            monthly: savingsAmt,
            // The tolerance stops float noise such as 9.000000000000002
            // from adding a month.
            fromMonth:
              Math.ceil(
                Math.max(plan.goalsNeeded - plan.goalsFunded, 0) / savingsAmt -
                  1e-9
              ) + 1,
          }
        : null,
  };
  return { ...figures, values };
}

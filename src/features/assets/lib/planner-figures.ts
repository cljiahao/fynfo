import {
  computeHouseholdPlan,
  type HouseholdPlan,
  type HouseholdPlanInput,
} from '@/features/household';
import {
  calculateMonthlyCpfForPlanning,
  type SalaryData,
} from '@/features/salary';
import {
  DEFAULT_DIVIDEND_SPEND_SHARE_PCT,
  DEFAULT_DIVIDEND_SPEND_THRESHOLD_PCT,
  DEFAULT_EMERGENCY_MONTHS,
  DEFAULT_INSURANCE_PCT,
  DEFAULT_WAR_CHEST_MONTHS,
} from '../constants';
import type { PlannerSettingsData, SnapshotData } from '../types';
import { derivePersonalSurplus } from './personal-surplus';
import {
  computeSalaryPlan,
  sumByCategory,
  type SalaryPlan,
} from './salary-plan';

/**
 * The record the planner takes its salary from. Every figure that must agree
 * with the plan reads it here; a bonus-only month has no salary to offer.
 */
export function latestSalaryRecord(
  records: SalaryData[]
): SalaryData | undefined {
  return records.findLast((record) =>
    record.lines.some((line) => line.type === 'salary')
  );
}

export const DEFAULT_PLANNER_SETTINGS: PlannerSettingsData = {
  emergencyMonths: DEFAULT_EMERGENCY_MONTHS,
  warChestMonths: DEFAULT_WAR_CHEST_MONTHS,
  titheEnabled: true,
  tithePct: 10,
  allowanceEnabled: false,
  allowancePct: 5,
  expenseBufferPct: 0,
  insurancePct: DEFAULT_INSURANCE_PCT,
  dividendSpendThresholdPct: DEFAULT_DIVIDEND_SPEND_THRESHOLD_PCT,
  dividendSpendSharePct: DEFAULT_DIVIDEND_SPEND_SHARE_PCT,
};

export interface PlannerFiguresInput {
  salary: number;
  /** Monthly expenses: the per-browser override, else the rounded recent average. */
  expenses: number;
  settings: {
    emergencyMonths: number;
    warChestMonths: number;
    titheEnabled: boolean;
    tithePctInput: number;
    allowanceEnabled: boolean;
    allowancePctInput: number;
    expenseBufferPct: number;
    insurancePct: number;
  };
  snapshot?: Pick<SnapshotData, 'entries'>;
  /** Ready household input, or null when the household is unavailable. */
  household: HouseholdPlanInput | null;
  now: Date;
}

export interface PlannerFigures {
  plan: SalaryPlan;
  householdPlan: HouseholdPlan | null;
  surplus: number;
  /** Spare savings the household plan already counts on; not deployable. */
  householdEarmark: number;
}

/**
 * The salary-plan figures behind the planner screen. Pure and shared, so the
 * planner and the published investable amount derive from one code path.
 */
export function computePlannerFigures(
  input: PlannerFiguresInput
): PlannerFigures {
  const { salary, expenses, settings, snapshot, household, now } = input;
  const currentSavings = snapshot
    ? sumByCategory(snapshot.entries, 'savings')
    : 0;
  const currentBonds = snapshot ? sumByCategory(snapshot.entries, 'bonds') : 0;

  // The surplus depends only on savings, bonds and expenses, so it is known
  // before the household figure and the two steps never form a cycle.
  const surplus =
    derivePersonalSurplus({
      snapshots: snapshot ? [snapshot] : [],
      settings: {
        emergencyMonths: settings.emergencyMonths,
        warChestMonths: settings.warChestMonths,
      },
      averageExpense: expenses,
      override: expenses,
    }) ?? 0;
  const householdPlan = household
    ? computeHouseholdPlan(household, { surplus, now })
    : null;

  const plan = computeSalaryPlan({
    salary,
    expenses,
    emergencyMonths: settings.emergencyMonths,
    warChestMonths: settings.warChestMonths,
    titheEnabled: settings.titheEnabled,
    tithePctInput: settings.tithePctInput,
    allowanceEnabled: settings.allowanceEnabled,
    allowancePctInput: settings.allowancePctInput,
    currentSavings,
    currentBonds,
    expenseBufferPct: settings.expenseBufferPct,
    insurancePctInput: settings.insurancePct,
    householdMonthlyDeduction: householdPlan ? householdPlan.monthly : 0,
    employeeCpfMonthly: calculateMonthlyCpfForPlanning(
      salary,
      now.getFullYear(),
      now.getMonth() + 1
    ),
  });
  return {
    plan,
    householdPlan,
    surplus,
    householdEarmark: householdPlan ? householdPlan.surplusUsed : 0,
  };
}

/** Saved settings in the shape the planner form holds them. */
export function plannerFormSettings(
  saved: PlannerSettingsData
): PlannerFiguresInput['settings'] {
  return {
    emergencyMonths: saved.emergencyMonths,
    warChestMonths: saved.warChestMonths,
    titheEnabled: saved.titheEnabled,
    tithePctInput: saved.tithePct,
    allowanceEnabled: saved.allowanceEnabled,
    allowancePctInput: saved.allowancePct,
    expenseBufferPct: saved.expenseBufferPct ?? 0,
    insurancePct: saved.insurancePct ?? DEFAULT_INSURANCE_PCT,
  };
}

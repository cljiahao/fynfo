import {
  DEFAULT_EMERGENCY_MONTHS,
  DEFAULT_WAR_CHEST_MONTHS,
} from '../constants';
import type { PlannerSettingsData, SnapshotData } from '../types';
import { computeSalaryPlan, sumByCategory } from './salary-plan';

export interface PersonalSurplusInput {
  /** Oldest first; the last element is the latest snapshot. */
  snapshots: readonly Pick<SnapshotData, 'entries'>[];
  /** Saved planner settings; null or undefined falls back to the defaults. */
  settings?: Pick<
    PlannerSettingsData,
    'emergencyMonths' | 'warChestMonths'
  > | null;
  /** Recent monthly expense average, rounded here like the planner does. */
  averageExpense: number;
  /** Per-browser expenses override; wins over the average when set. */
  override: number | null;
}

export interface PersonalReserves {
  emergencyMonths: number;
  emergencyTarget: number;
  warChestMonths: number;
  warChestTarget: number;
  /** Latest snapshot's savings total. */
  savings: number;
  /** Latest snapshot's bonds total. */
  bonds: number;
  /** Savings and bonds above both targets; never negative. */
  surplus: number;
}

/**
 * The emergency fund and war chest the personal planner holds back, from the
 * latest snapshot. Null when there is no snapshot to read.
 */
export function derivePersonalReserves(
  input: PersonalSurplusInput
): PersonalReserves | null {
  const snapshot = input.snapshots.at(-1);
  if (!snapshot) return null;
  const emergencyMonths =
    input.settings?.emergencyMonths ?? DEFAULT_EMERGENCY_MONTHS;
  const warChestMonths =
    input.settings?.warChestMonths ?? DEFAULT_WAR_CHEST_MONTHS;
  const savings = sumByCategory(snapshot.entries, 'savings');
  const bonds = sumByCategory(snapshot.entries, 'bonds');
  const plan = computeSalaryPlan({
    salary: 0,
    expenses: input.override ?? Math.round(input.averageExpense),
    emergencyMonths,
    warChestMonths,
    titheEnabled: false,
    tithePctInput: 0,
    allowanceEnabled: false,
    allowancePctInput: 0,
    currentSavings: savings,
    currentBonds: bonds,
  });
  return {
    emergencyMonths,
    emergencyTarget: plan.emergencyFundGoal,
    warChestMonths,
    warChestTarget: plan.warChestGoal,
    savings,
    bonds,
    surplus: Math.max(0, plan.goalsFunded - plan.goalsNeeded),
  };
}

/**
 * Savings and bonds above the emergency fund and war chest, the same figure
 * the personal planner treats as spare. Null when there is no snapshot to
 * read, so callers never show a number from missing data.
 */
export function derivePersonalSurplus(
  input: PersonalSurplusInput
): number | null {
  return derivePersonalReserves(input)?.surplus ?? null;
}

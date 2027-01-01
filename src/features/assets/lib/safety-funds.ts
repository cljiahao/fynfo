/** Below this a difference shows as $0.00, so it counts as nothing. */
export const HALF_CENT = 0.005;

export type SafetyFund = 'savings' | 'bonds';

export interface SafetyFundsInput {
  savings: number;
  bonds: number;
  emergencyTarget: number;
  warChestTarget: number;
}

export interface SafetyMove {
  amount: number;
  from: SafetyFund;
  to: SafetyFund;
}

export interface SafetyFundsPosition {
  /** What both funds together still miss; 0 when the combined total covers both. */
  remaining: number;
  /** A transfer from the fund over its target to the one short of it. */
  move: SafetyMove | null;
}

const atLeastHalfCent = (value: number) => (value >= HALF_CENT ? value : 0);

export function safetyFundsPosition({
  savings,
  bonds,
  emergencyTarget,
  warChestTarget,
}: SafetyFundsInput): SafetyFundsPosition {
  const remaining = atLeastHalfCent(
    emergencyTarget + warChestTarget - savings - bonds
  );
  const savingsGap = emergencyTarget - savings;
  const bondsGap = warChestTarget - bonds;
  const toBonds = atLeastHalfCent(Math.min(-savingsGap, bondsGap));
  const toSavings = atLeastHalfCent(Math.min(-bondsGap, savingsGap));
  const move: SafetyMove | null =
    toBonds > 0
      ? { amount: toBonds, from: 'savings', to: 'bonds' }
      : toSavings > 0
        ? { amount: toSavings, from: 'bonds', to: 'savings' }
        : null;
  return { remaining, move };
}

export interface SafetyFullBy {
  months: number;
  /** First day of the month the funds are full in. */
  month: Date;
}

/** Null when nothing is missing or nothing is being set aside. */
export function safetyFullBy(
  remaining: number,
  savingsAmt: number,
  now: Date
): SafetyFullBy | null {
  if (remaining < HALF_CENT || savingsAmt < HALF_CENT) return null;
  // Float noise such as 9.000000000000002 must not add a month.
  const months = Math.ceil(remaining / savingsAmt - 1e-9);
  return {
    months,
    month: new Date(now.getFullYear(), now.getMonth() + months, 1),
  };
}

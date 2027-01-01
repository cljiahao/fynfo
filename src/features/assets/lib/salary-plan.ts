import type { ExpenseData } from '@/features/expenses';
import {
  isCountedInExpenseTotals,
  isSpendingRecord,
  ledgerEffect,
} from '@/features/expenses';
import { formatSGD } from '@/lib/utils/currency';
import {
  DEFAULT_INSURANCE_PCT,
  SAFETY_TOP_UP_MONTHS,
  SHORTFALL_IMPACT_MONTHS,
} from '../constants';
import type { AssetCategory, SnapshotData } from '../types';
import { HALF_CENT } from './safety-funds';

export function ceilToThousand(value: number): number {
  return Math.ceil(value / 1000) * 1000;
}

export function sumByCategory(
  entries: SnapshotData['entries'],
  category: AssetCategory
): number {
  return entries
    .filter((e) => e.category === category)
    .reduce((sum, e) => sum + e.amount, 0);
}

export interface RecentAvgExpense {
  average: number;
  monthsUsed: number;
  /** Months in the window whose spending comes to more than zero. */
  monthsWithSpend: number;
}

/**
 * Average of the user's own monthly spend over the last `months` full
 * calendar months for the expenses `include` accepts, leaving out the current
 * partial month so it cannot dilute the figure. The divisor runs from the
 * first month with any matching expense to the last full month (at most
 * `months`), so quiet months in between count as 0.
 */
function recentMonthlyAverage(
  expenses: ExpenseData[] | undefined,
  now: Date,
  months: number,
  include: (e: ExpenseData) => boolean,
  historyInclude: (e: ExpenseData) => boolean = include
): RecentAvgExpense {
  const none = { average: 0, monthsUsed: 0, monthsWithSpend: 0 };
  if (!expenses?.length || months <= 0) return none;
  const monthKey = (y: number, m: number) =>
    `${y}-${String(m + 1).padStart(2, '0')}`;
  const end = monthKey(now.getFullYear(), now.getMonth());
  const startDate = new Date(now.getFullYear(), now.getMonth() - months, 1);
  const start = monthKey(startDate.getFullYear(), startDate.getMonth());

  const monthTotals = new Map<string, number>();
  let first: string | null = null;
  for (const e of expenses) {
    const key = e.date.slice(0, 7);
    if (key < start || key >= end) continue;
    if (
      isSpendingRecord(e) &&
      historyInclude(e) &&
      (first === null || key < first)
    )
      first = key;
    if (!isSpendingRecord(e) || !include(e)) continue;
    monthTotals.set(key, (monthTotals.get(key) ?? 0) + ledgerEffect(e));
  }
  if (monthTotals.size === 0 || first === null) return none;
  const total = Array.from(monthTotals.values()).reduce((a, v) => a + v, 0);
  const [fy, fm] = first.split('-').map(Number);
  const span = (now.getFullYear() - fy) * 12 + (now.getMonth() + 1 - fm);
  const monthsUsed = Math.min(months, Math.max(1, span));
  const monthsWithSpend = Array.from(monthTotals.values()).filter(
    (monthTotal) => monthTotal > 0
  ).length;
  return { average: total / monthsUsed, monthsUsed, monthsWithSpend };
}

export function calcRecentAvgExpense(
  expenses: ExpenseData[] | undefined,
  now: Date,
  months = 12
): RecentAvgExpense {
  return recentMonthlyAverage(expenses, now, months, (e) =>
    isCountedInExpenseTotals(e.type)
  );
}

/** Insurance premiums are excluded from expense totals, so they are averaged separately. */
export function calcRecentInsuranceAvg(
  expenses: ExpenseData[] | undefined,
  now: Date,
  months = 12
): RecentAvgExpense {
  return recentMonthlyAverage(
    expenses,
    now,
    months,
    (e) => e.type === 'insurance',
    // Annual premiums land in one month; dividing by months since the first
    // premium would overstate the monthly cost, so use overall history.
    () => true
  );
}

/** Average monthly premiums as a percent of take-home; null hides the hint. */
export function insuranceHintPct(
  avgMonthly: number,
  netAfterCpf: number
): number | null {
  if (!(netAfterCpf > 0) || !(avgMonthly > 0)) return null;
  return (avgMonthly / netAfterCpf) * 100;
}

/** Share of take-home going to savings and investing, as a percent. */
export function plannedSavingsRatePct(
  net: number | null,
  investing: number,
  savings: number
): number | null {
  if (net === null || !Number.isFinite(net) || net <= 0) return null;
  return ((investing + savings) / net) * 100;
}

export interface SalaryPlanInput {
  salary: number;
  expenses: number;
  emergencyMonths: number;
  warChestMonths: number;
  titheEnabled: boolean;
  tithePctInput: number;
  allowanceEnabled: boolean;
  allowancePctInput: number;
  currentSavings: number;
  currentBonds: number;
  /** Monthly set-aside for household goals and budgets; default 0. */
  householdMonthlyDeduction?: number;
  /** Accepted for old scenario payloads and ignored. */
  householdReserve?: number;
  /** Extra cushion on top of expenses, as a percent of expenses; default 0. */
  expenseBufferPct?: number;
  /** Insurance slice as a percent of net pay; default DEFAULT_INSURANCE_PCT. */
  insurancePctInput?: number;
  /**
   * Monthly employee CPF. When absent the legacy flat 20% applies, which keeps
   * saved scenarios computing as before.
   */
  employeeCpfMonthly?: number | null;
}

export interface SalaryPlan {
  netAfterCpf: number;
  expensesPct: number;
  insurancePct: number;
  tithePct: number;
  allowancePct: number;
  savingsPct: number;
  investmentPct: number;
  emergencyFundGoal: number;
  warChestGoal: number;
  emergencyFulfilled: boolean;
  warChestFulfilled: boolean;
  goalsFulfilled: boolean;
  goalsNeeded: number;
  goalsFunded: number;
  savingsAmt: number;
  expensesAmt: number;
  insuranceAmt: number;
  investmentAmt: number;
  titheAmt: number;
  allowanceAmt: number;
  householdPct: number;
  householdAmt: number;
  householdShortfallAmt: number;
  bufferPct: number;
  bufferAmt: number;
}

/**
 * Monthly take-home allocation. Net is salary after the employee CPF passed
 * in (which honours the OW ceiling), or a flat 20% when none is given, as for
 * scenarios saved under the flat-CPF model. Fixed slices (expenses, insurance,
 * optional tithe/allowance) are taken first;
 * the remainder funds savings until the emergency + war-chest goals are met,
 * then flows to investment. Pure — all inputs passed in.
 */
export function computeSalaryPlan(input: SalaryPlanInput): SalaryPlan {
  const {
    salary,
    expenses,
    emergencyMonths,
    warChestMonths,
    titheEnabled,
    tithePctInput,
    allowanceEnabled,
    allowancePctInput,
    currentSavings,
    currentBonds,
  } = input;
  const householdMonthlyDeduction = Math.max(
    0,
    input.householdMonthlyDeduction ?? 0
  );
  const bufferInputPct = Math.max(0, input.expenseBufferPct ?? 0);
  const bufferAmt = (expenses * bufferInputPct) / 100;

  const cpf = input.employeeCpfMonthly;
  // The flat 20% keeps saved scenarios of model allocation-flat-cpf-v1 stable.
  const netAfterCpf =
    cpf !== undefined && cpf !== null && Number.isFinite(cpf) && cpf >= 0
      ? Math.max(0, salary - cpf)
      : salary * 0.8;

  const expensesPct = netAfterCpf > 0 ? expenses / netAfterCpf : 0;
  const rawInsurancePct = input.insurancePctInput;
  const insurancePct =
    Math.max(
      0,
      typeof rawInsurancePct === 'number' && Number.isFinite(rawInsurancePct)
        ? rawInsurancePct
        : DEFAULT_INSURANCE_PCT
    ) / 100;
  const tithePct = titheEnabled ? tithePctInput / 100 : 0;
  const allowancePct = allowanceEnabled ? allowancePctInput / 100 : 0;

  const emergencyFundGoal = ceilToThousand(expenses * emergencyMonths);
  const warChestGoal = ceilToThousand(expenses * warChestMonths);

  const householdPct =
    netAfterCpf > 0 ? householdMonthlyDeduction / netAfterCpf : 0;

  const bufferPct = netAfterCpf > 0 ? bufferAmt / netAfterCpf : 0;

  const usedPct =
    expensesPct +
    bufferPct +
    insurancePct +
    tithePct +
    allowancePct +
    householdPct;
  const available =
    netAfterCpf -
    expenses -
    bufferAmt -
    netAfterCpf * (insurancePct + tithePct + allowancePct) -
    householdMonthlyDeduction;
  const cappedPct = Math.max(1 - usedPct, 0);

  let savingsPct = 0;
  let investmentPct = 0;

  const emergencyFulfilled = currentSavings >= emergencyFundGoal;
  const warChestFulfilled = currentBonds >= warChestGoal;
  const goalsFulfilled = emergencyFulfilled && warChestFulfilled;

  const goalsNeeded = emergencyFundGoal + warChestGoal;
  const goalsFunded = currentSavings + currentBonds;

  if (netAfterCpf > 0) {
    if (!goalsFulfilled && usedPct < 1) {
      const remaining = Math.max(goalsNeeded - goalsFunded, 0);
      const average = remaining / SAFETY_TOP_UP_MONTHS;
      const cappedAmount = cappedPct * netAfterCpf;
      savingsPct = average < cappedAmount ? average / netAfterCpf : cappedPct;
    }
    investmentPct = Math.max(cappedPct - savingsPct, 0);
  }

  return {
    netAfterCpf,
    expensesPct,
    insurancePct,
    tithePct,
    allowancePct,
    savingsPct,
    investmentPct,
    emergencyFundGoal,
    warChestGoal,
    emergencyFulfilled,
    warChestFulfilled,
    goalsFulfilled,
    goalsNeeded,
    goalsFunded,
    savingsAmt: netAfterCpf * savingsPct,
    expensesAmt: expenses,
    insuranceAmt: netAfterCpf * insurancePct,
    investmentAmt: netAfterCpf * investmentPct,
    titheAmt: netAfterCpf * tithePct,
    allowanceAmt: netAfterCpf * allowancePct,
    householdPct,
    householdAmt: householdMonthlyDeduction,
    householdShortfallAmt: Math.max(0, -available),
    bufferPct,
    bufferAmt,
  };
}

/** One-line status shown above the plan; always returns text. */
export function planStateLine(
  plan: SalaryPlan,
  mask: (value: string) => string
): string {
  const amount = (value: number) => mask(formatSGD(value));
  // An excess in one fund covers a gap in the other, so the combined total
  // decides; this also keeps a "$0.00 short" off the screen.
  const short = plan.goalsNeeded - plan.goalsFunded;
  if (short >= HALF_CENT) {
    return `Savings ${amount(short)} short of emergency + war chest (${amount(plan.goalsNeeded)})`;
  }
  return `Investing ${amount(plan.investmentAmt)} a month`;
}

/**
 * A shortfall caused by a deadline N months away stops recurring once that
 * deadline passes, so the projection never runs longer than the binding
 * deadline nor than the cap.
 */
export function shortfallImpactMonths(bindingMonths: number | null): number {
  if (bindingMonths === null || !Number.isFinite(bindingMonths))
    return SHORTFALL_IMPACT_MONTHS;
  return Math.min(Math.max(1, bindingMonths), SHORTFALL_IMPACT_MONTHS);
}

export interface ShortfallImpactInput {
  shortfallPerMonth: number;
  /** Months the shortfall repeats; callers cap it at SHORTFALL_IMPACT_MONTHS. */
  monthsHorizon: number;
  currentSavings: number;
  expenses: number;
  emergencyMonths: number;
}

export interface ShortfallImpact {
  projectedSavings: number;
  monthsCovered: number;
  emergencyMonths: number;
}

/**
 * Projects the savings balance after drawing the monthly shortfall for the
 * horizon. Only the savings category is drawn, not bonds.
 */
export function computeShortfallImpact(
  input: ShortfallImpactInput
): ShortfallImpact {
  const projectedSavings =
    input.currentSavings - input.shortfallPerMonth * input.monthsHorizon;
  return {
    projectedSavings,
    monthsCovered:
      input.expenses > 0 ? Math.max(0, projectedSavings) / input.expenses : 0,
    emergencyMonths: input.emergencyMonths,
  };
}

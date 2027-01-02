import { calculateMonthlyCpfForPlanning } from '@/features/salary';
import { SCENARIO_SLICES } from '../constants';
import type { ScenarioPayload } from '../types';
import type { FreedomInput } from './freedom-projection';
import { computeSalaryPlan, type SalaryPlan } from './salary-plan';

/**
 * The one computation behind a scenario. The flat-CPF model ignores buffer and
 * insurance inputs so that scenarios saved under it keep their results. CPF is
 * derived here, not stored, so that editing the salary stays correct.
 */
export function scenarioPlan({
  model,
  capturedAt,
  inputs,
}: Pick<ScenarioPayload, 'model' | 'capturedAt' | 'inputs'>): SalaryPlan {
  if (model === 'allocation-flat-cpf-v1') {
    return computeSalaryPlan({
      ...inputs,
      expenseBufferPct: undefined,
      insurancePctInput: undefined,
      employeeCpfMonthly: undefined,
    });
  }
  const captured = new Date(capturedAt);
  return computeSalaryPlan({
    ...inputs,
    employeeCpfMonthly: calculateMonthlyCpfForPlanning(
      inputs.salary,
      captured.getFullYear(),
      captured.getMonth() + 1
    ),
  });
}

/** Safety savings that join investing once the safety goals are funded. */
export function safetyReleaseFor({
  savingsAmt,
  goalsNeeded,
  goalsFunded,
}: Pick<
  SalaryPlan,
  'savingsAmt' | 'goalsNeeded' | 'goalsFunded'
>): FreedomInput['safetyRelease'] {
  if (!(savingsAmt > 0)) return null;
  return {
    monthly: savingsAmt,
    // The tolerance stops float noise such as 9.000000000000002 from adding a
    // month.
    fromMonth:
      Math.ceil(Math.max(goalsNeeded - goalsFunded, 0) / savingsAmt - 1e-9) + 1,
  };
}

/** What the live freedom date is built from, for a what-if to be compared with. */
export interface LiveFreedomBasis {
  input: FreedomInput;
  goalsMonthly: number;
  budgetsMonthly: number;
  householdIncluded: boolean;
}

/**
 * The live projection input with only what the scenario changes replaced.
 * Today's household stands in for the amount captured with the scenario, so the
 * two dates differ by the scenario alone.
 */
export function whatIfFreedomInput(
  { input, goalsMonthly, budgetsMonthly }: LiveFreedomBasis,
  scenario: Pick<ScenarioPayload, 'model' | 'capturedAt' | 'inputs'>
): FreedomInput {
  const plan = scenarioPlan({
    ...scenario,
    inputs: {
      ...scenario.inputs,
      householdMonthlyDeduction: goalsMonthly + budgetsMonthly,
    },
  });
  return {
    ...input,
    annualCost:
      12 * (scenario.inputs.expenses + plan.bufferAmt + budgetsMonthly),
    monthlyInvesting: plan.investmentAmt,
    savingsMonthly: plan.savingsAmt,
    netMonthlyIncome: plan.netAfterCpf > 0 ? plan.netAfterCpf : null,
    safetyRelease: safetyReleaseFor(plan),
  };
}

/** Scenario persistence and presentation must qualify the displayed percentages too. */
export function isScenarioPlanFinite(plan: SalaryPlan): boolean {
  return (
    Object.values(plan).every(
      (value) => typeof value !== 'number' || Number.isFinite(value)
    ) &&
    SCENARIO_SLICES.every(
      (slice) =>
        Number.isFinite(plan[slice.percent] * 100) &&
        Number.isFinite(
          plan.netAfterCpf > 0
            ? (plan[slice.amount] / plan.netAfterCpf) * 100
            : 0
        )
    )
  );
}

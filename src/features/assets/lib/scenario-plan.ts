import { calculateMonthlyCpfForPlanning } from '@/features/salary';
import { SCENARIO_SLICES } from '../constants';
import type { ScenarioPayload } from '../types';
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

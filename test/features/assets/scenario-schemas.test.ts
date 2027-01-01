import { computePlannerFigures } from '@/features/assets/lib/planner-figures';
import { computeSalaryPlan } from '@/features/assets/lib/salary-plan';
import { scenarioPlan } from '@/features/assets/lib/scenario-plan';
import {
  scenarioPayloadSchema,
  scenarioRevisionSchema,
} from '@/features/assets/schemas';
import { describe, expect, it } from 'vitest';

const payload = {
  schemaVersion: 1,
  name: 'Synthetic plan',
  model: 'allocation-flat-cpf-v1',
  currency: 'SGD',
  capturedAt: '2026-10-10T00:00:00.000Z',
  inputs: {
    salary: 5000,
    expenses: 1500,
    emergencyMonths: 3.5,
    warChestMonths: 9,
    titheEnabled: true,
    tithePctInput: 10,
    allowanceEnabled: false,
    allowancePctInput: 5,
    currentSavings: -100,
    currentBonds: 2000,
  },
};
describe('scenario household fields', () => {
  it('still validates a stored payload without the household figures', () => {
    expect(scenarioPayloadSchema.safeParse(payload).success).toBe(true);
  });

  it('accepts and bounds the optional household figures', () => {
    const withHousehold = (extra: Record<string, number>) =>
      scenarioPayloadSchema.safeParse({
        ...payload,
        inputs: { ...payload.inputs, ...extra },
      }).success;
    expect(
      withHousehold({ householdMonthlyDeduction: 400, householdReserve: 9000 })
    ).toBe(true);
    expect(withHousehold({ householdMonthlyDeduction: -1 })).toBe(false);
    expect(withHousehold({ householdReserve: 1e9 + 1 })).toBe(false);
  });
});

describe('scenario storage contract', () => {
  it('preserves all ten inputs, fractional months and negative captured balances', () => {
    const parsed = scenarioPayloadSchema.parse(payload);
    expect(parsed.inputs).toEqual(payload.inputs);
    expect(computeSalaryPlan(parsed.inputs)).toEqual(
      computeSalaryPlan(payload.inputs)
    );
  });
  it.each([
    { schemaVersion: 2 },
    { model: 'future' },
    { currency: 'USD' },
    { name: '   ' },
    { name: 'x'.repeat(81) },
    { capturedAt: '2026-10-10' },
    { extra: true },
  ])('rejects incompatible payload %o', (patch) => {
    expect(
      scenarioPayloadSchema.safeParse({ ...payload, ...patch }).success
    ).toBe(false);
  });
  it.each([
    { salary: Infinity },
    { expenses: -1 },
    { salary: 1e9 + 1 },
    { emergencyMonths: 121 },
    { tithePctInput: 101 },
    { currentBonds: -1e9 - 1 },
    { allowanceEnabled: 1 },
    { extra: true },
  ])('rejects invalid inputs %o', (patch) => {
    expect(
      scenarioPayloadSchema.safeParse({
        ...payload,
        inputs: { ...payload.inputs, ...patch },
      }).success
    ).toBe(false);
  });
  it.each([
    '0',
    '-1',
    '01',
    '1.0',
    '9223372036854775808',
    '99999999999999999999',
  ])('rejects unsafe revision %s', (revision) =>
    expect(scenarioRevisionSchema.safeParse(revision).success).toBe(false)
  );
  it('keeps bigint revisions as exact decimal text', () =>
    expect(scenarioRevisionSchema.parse('9223372036854775807')).toBe(
      '9223372036854775807'
    ));
});

// Captured from the flat-CPF computation, so a saved scenario never moves.
const savedInputs = {
  salary: 10000,
  expenses: 3000,
  emergencyMonths: 3,
  warChestMonths: 9,
  titheEnabled: true,
  tithePctInput: 10,
  allowanceEnabled: true,
  allowancePctInput: 5,
  currentSavings: 9000,
  currentBonds: 9000,
};
const savedPlan = {
  netAfterCpf: 8000,
  expensesPct: 0.375,
  insurancePct: 0.05,
  tithePct: 0.1,
  allowancePct: 0.05,
  savingsPct: 0.25,
  investmentPct: 0.17499999999999993,
  emergencyFundGoal: 9000,
  warChestGoal: 27000,
  emergencyFulfilled: true,
  warChestFulfilled: false,
  goalsFulfilled: false,
  goalsNeeded: 36000,
  goalsFunded: 18000,
  savingsAmt: 2000,
  expensesAmt: 3000,
  insuranceAmt: 400,
  investmentAmt: 1399.9999999999995,
  titheAmt: 800,
  allowanceAmt: 400,
  householdPct: 0,
  householdAmt: 0,
  householdShortfallAmt: 0,
  bufferPct: 0,
  bufferAmt: 0,
};

const exampleInputs = {
  salary: 10000,
  expenses: 3000,
  emergencyMonths: 3,
  warChestMonths: 9,
  titheEnabled: true,
  tithePctInput: 10,
  allowanceEnabled: false,
  allowancePctInput: 5,
  currentSavings: 9000,
  currentBonds: 27000,
  expenseBufferPct: 10,
  insurancePctInput: 3,
};
const example = (capturedAt: string) =>
  scenarioPlan({
    model: 'allocation-cpf-v2',
    capturedAt,
    inputs: exampleInputs,
  });

describe('scenario models', () => {
  it('keeps every figure of a flat-CPF scenario', () => {
    const plan = scenarioPlan({
      model: 'allocation-flat-cpf-v1',
      capturedAt: payload.capturedAt,
      inputs: savedInputs,
    });
    expect(plan).toEqual(savedPlan);
  });

  it('keeps the household figures of a flat-CPF scenario', () => {
    const plan = scenarioPlan({
      model: 'allocation-flat-cpf-v1',
      capturedAt: payload.capturedAt,
      inputs: {
        ...savedInputs,
        currentBonds: 40000,
        householdMonthlyDeduction: 500,
      },
    });
    expect(plan.netAfterCpf).toBe(8000);
    expect(plan.householdAmt).toBe(500);
    expect(plan.investmentAmt).toBe(2899.9999999999995);
  });

  it('gives a flat-CPF scenario no buffer and fixed insurance', () => {
    const plan = scenarioPlan({
      model: 'allocation-flat-cpf-v1',
      capturedAt: payload.capturedAt,
      inputs: { ...savedInputs, expenseBufferPct: 10, insurancePctInput: 3 },
    });
    expect(plan).toEqual(savedPlan);
  });

  it('applies the wage ceiling, buffer and insurance of the captured month', () => {
    const plan = example('2026-06-15T00:00:00.000Z');
    expect(plan.netAfterCpf).toBe(8400);
    expect(plan.bufferAmt).toBe(300);
    expect(plan.investmentAmt).toBeCloseTo(4008);
    expect(example('2025-06-15T00:00:00.000Z').netAfterCpf).toBe(8520);
  });

  it('equals the live plan for the same inputs and month', () => {
    const capturedAt = '2027-03-15T00:00:00.000Z';
    const { currentSavings, currentBonds, insurancePctInput, ...settings } =
      exampleInputs;
    const live = computePlannerFigures({
      salary: settings.salary,
      expenses: settings.expenses,
      settings: { ...settings, insurancePct: insurancePctInput },
      snapshot: {
        entries: [
          { category: 'savings', account: 'a', amount: currentSavings },
          { category: 'bonds', account: 'b', amount: currentBonds },
        ],
      },
      household: null,
      now: new Date(capturedAt),
    });
    expect(example(capturedAt)).toEqual(live.plan);
  });

  it('accepts both models with the buffer and insurance inputs bounded', () => {
    const parse = (inputs: Record<string, number>) =>
      scenarioPayloadSchema.safeParse({
        ...payload,
        model: 'allocation-cpf-v2',
        inputs: { ...payload.inputs, ...inputs },
      }).success;
    expect(scenarioPayloadSchema.safeParse(payload).success).toBe(true);
    expect(parse({ expenseBufferPct: 10, insurancePctInput: 3 })).toBe(true);
    expect(parse({ expenseBufferPct: 101 })).toBe(false);
    expect(parse({ insurancePctInput: -1 })).toBe(false);
  });
});

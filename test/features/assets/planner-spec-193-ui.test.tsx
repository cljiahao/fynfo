// @vitest-environment jsdom
import { SalaryPlanner } from '@/features/assets/components/salary-planner';
import { AmountVisibilityProvider } from '@/features/privacy';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { salaryRow } from '../../helpers/salary-fixture';

const api = vi.hoisted(() => ({
  getSalaryRecords: vi.fn(),
  getExpenses: vi.fn(),
  getPlannerSettings: vi.fn(),
  upsertPlannerSettings: vi.fn(),
  getScenarios: vi.fn(),
  getHouseholdPlanInput: vi.fn(),
}));
vi.mock('@/features/salary/actions/salary-actions', () => ({
  getSalaryRecords: api.getSalaryRecords,
}));
vi.mock('@/features/expenses/actions/expense-actions', () => ({
  getExpenses: api.getExpenses,
}));
vi.mock('@/features/assets/actions/planner-actions', () => ({
  getPlannerSettings: api.getPlannerSettings,
  upsertPlannerSettings: api.upsertPlannerSettings,
}));
vi.mock('@/features/assets/actions/scenario-actions', () => ({
  getScenarios: api.getScenarios,
  createScenario: vi.fn(),
  updateScenario: vi.fn(),
  deleteScenario: vi.fn(),
}));
vi.mock('@/features/household/actions/plan-actions', () => ({
  getHouseholdPlanInput: api.getHouseholdPlanInput,
}));

const SETTINGS = {
  emergencyMonths: 3,
  warChestMonths: 9,
  titheEnabled: false,
  tithePct: 10,
  allowanceEnabled: false,
  allowancePct: 5,
};

function expense(monthsAgo: number, amount: number, type = 'food_drink') {
  const now = new Date();
  return {
    id: `${type}-${monthsAgo}`,
    date: new Date(
      now.getFullYear(),
      now.getMonth() - monthsAgo,
      15
    ).toISOString(),
    type,
    item: 'x',
    info: '',
    amount,
    splitType: 'self',
    splits: [],
  };
}

function mount() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <AmountVisibilityProvider>
        <SalaryPlanner />
      </AmountVisibilityProvider>
    </QueryClientProvider>
  );
}

beforeEach(() => {
  window.localStorage.clear();
  api.getSalaryRecords.mockResolvedValue([salaryRow('2026-02', 5000, 0)]);
  api.getPlannerSettings.mockResolvedValue(SETTINGS);
  api.upsertPlannerSettings.mockResolvedValue(undefined);
  api.getScenarios.mockResolvedValue([]);
  api.getHouseholdPlanInput.mockResolvedValue(null);
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const expensesRow = () => screen.findByRole('button', { name: /^Expenses/ });
const insuranceRow = () => screen.findByRole('button', { name: /^Insurance/ });

describe('expense trend in the Expenses row', () => {
  it('says the last 3 months are higher, with the rounded percent', async () => {
    api.getExpenses.mockResolvedValue([
      expense(4, 1000),
      expense(3, 1500),
      expense(2, 1500),
      expense(1, 1500),
    ]);
    mount();
    expect(await expensesRow()).toHaveTextContent(
      '12-month average; last 3 months 9% higher'
    );
  });

  it('says they are lower, with the rounded percent', async () => {
    api.getExpenses.mockResolvedValue([
      expense(4, 2000),
      expense(3, 1000),
      expense(2, 1000),
      expense(1, 1000),
    ]);
    mount();
    expect(await expensesRow()).toHaveTextContent(
      '12-month average; last 3 months 20% lower'
    );
  });

  it('shows no trend inside the 5% band', async () => {
    api.getExpenses.mockResolvedValue(
      [4, 3, 2, 1].map((m) => expense(m, 1000))
    );
    mount();
    const row = await expensesRow();
    expect(row).toHaveTextContent('12-month average');
    expect(row).not.toHaveTextContent(/higher|lower/);
  });

  it('shows none until 3 full months of data', async () => {
    api.getExpenses.mockResolvedValue([expense(2, 1000), expense(1, 2000)]);
    mount();
    expect(await expensesRow()).not.toHaveTextContent(/higher|lower/);
  });

  it('shows none beside an own figure', async () => {
    window.localStorage.setItem('fynfo:planner-expenses-override', '5000');
    api.getExpenses.mockResolvedValue([
      expense(4, 1000),
      expense(3, 1500),
      expense(2, 1500),
      expense(1, 1500),
    ]);
    mount();
    const row = await expensesRow();
    expect(row).toHaveTextContent('Your own figure');
    expect(row).not.toHaveTextContent(/higher|lower/);
  });
});

describe('premiums average', () => {
  it('sits beside the saved insurance percent', async () => {
    api.getPlannerSettings.mockResolvedValue({ ...SETTINGS, insurancePct: 8 });
    api.getExpenses.mockResolvedValue([
      expense(1, 1000),
      expense(1, 300, 'insurance'),
    ]);
    mount();
    expect(await insuranceRow()).toHaveTextContent('8% of take-home');
  });

  it('nets a salary above the OW ceiling differently from the 80% path', async () => {
    api.getSalaryRecords.mockResolvedValue([salaryRow('2026-02', 10000, 0)]);
    api.getExpenses.mockResolvedValue([
      expense(1, 1000),
      expense(1, 300, 'insurance'),
    ]);
    mount();
    // 300 / 8400 take-home (CPF capped at the ceiling), not 300 / 8000 (3.8%).
    expect(await insuranceRow()).toHaveTextContent('premiums average 3.6%');
  });

  it('shows premiums as a share of take-home when insurance expenses exist', async () => {
    api.getExpenses.mockResolvedValue([
      expense(1, 1000),
      expense(1, 300, 'insurance'),
    ]);
    mount();
    expect(await insuranceRow()).toHaveTextContent(
      '5% of take-home; premiums average 7.5%'
    );
  });

  it('is left out without insurance expenses', async () => {
    api.getExpenses.mockResolvedValue([expense(1, 1000)]);
    mount();
    expect(await insuranceRow()).not.toHaveTextContent('premiums average');
  });
});

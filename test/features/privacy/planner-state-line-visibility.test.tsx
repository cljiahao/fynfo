// @vitest-environment jsdom
import { SalaryPlanner } from '@/features/assets/components/salary-planner';
import { EXPENSES_OVERRIDE_STORAGE_KEY } from '@/features/assets/hooks/use-expenses-override';
import {
  AmountVisibilityProvider,
  AmountVisibilityToggle,
} from '@/features/privacy';
import { toSalaryData } from '@/features/salary/lib/income-aggregates';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  getSalaryRecords: vi.fn(),
  getExpenses: vi.fn(),
  getPlannerSettings: vi.fn(),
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
  upsertPlannerSettings: vi.fn(),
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

beforeEach(() => {
  window.localStorage.clear();
  api.getSalaryRecords.mockResolvedValue([
    toSalaryData('2026-01', [
      { id: 'a', type: 'salary', label: 'Acme', amount: 5000 },
    ]),
  ]);
  api.getExpenses.mockResolvedValue([]);
  api.getPlannerSettings.mockResolvedValue(null);
  api.getScenarios.mockResolvedValue([]);
  api.getHouseholdPlanInput.mockResolvedValue(null);
});
afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.resetAllMocks();
});

it.each([
  {
    state: 'short of the goals',
    expenses: '1000',
    wording: /\S+ a month goes to your safety funds first/,
  },
  {
    state: 'investing',
    expenses: null,
    wording: /\S+% of your \S+ take-home/,
  },
])(
  'masks the amounts in the headline when $state',
  async ({ expenses, wording }) => {
    if (expenses !== null)
      window.localStorage.setItem(EXPENSES_OVERRIDE_STORAGE_KEY, expenses);
    const client = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });
    render(
      <QueryClientProvider client={client}>
        <AmountVisibilityProvider>
          <AmountVisibilityToggle />
          <SalaryPlanner />
        </AmountVisibilityProvider>
      </QueryClientProvider>
    );
    const line = (await screen.findByText('You can invest each month'))
      .parentElement as HTMLElement;
    expect(line).toHaveTextContent(wording);
    expect(line).toHaveTextContent(/\$\d/);

    fireEvent.click(screen.getByRole('button', { name: 'Hide amounts' }));
    expect(line).toHaveTextContent(wording);
    expect(line).not.toHaveTextContent(/\d/);

    fireEvent.click(screen.getByRole('button', { name: 'Show amounts' }));
    expect(line).toHaveTextContent(/\$\d/);
    client.clear();
  }
);

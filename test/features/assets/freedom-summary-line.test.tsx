// @vitest-environment jsdom
import { FreedomSummaryLine } from '@/features/assets/components/freedom-summary-line';
import { type PlannerValues } from '@/features/assets/components/salary-planner';
import {
  AmountVisibilityProvider,
  HIDDEN_FINANCIAL_VALUE,
  useAmountVisibility,
} from '@/features/privacy';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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
vi.mock('@/features/assets/components/planning-scenarios', () => ({
  PlanningScenarios: () => null,
}));
vi.mock('@/features/equity', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/equity')>()),
  useDividends: () => ({ data: [] }),
  useExchangeRate: () => ({ data: 1.3, isError: false }),
}));

const WITH_ASSUMPTIONS = {
  emergencyMonths: 6,
  warChestMonths: 6,
  titheEnabled: false,
  tithePct: 10,
  allowanceEnabled: false,
  allowancePct: 5,
  expenseBufferPct: 0,
  freedomRealReturnPct: 4,
  freedomWithdrawalRatePct: 3.5,
};

const SNAPSHOT = {
  id: '2026-10',
  entries: [{ category: 'stocks' as const, account: 'a', amount: 100_000 }],
};

function plannerValues(over: Partial<PlannerValues> = {}): PlannerValues {
  return {
    investmentAmount: 1000,
    emergencyFundGoal: 0,
    warChestGoal: 0,
    householdEarmark: 0,
    expenses: 3000,
    savingsAmt: 0,
    netAfterCpf: 8000,
    bufferAmt: 0,
    budgetsMonthly: 0,
    goalsMonthly: 0,
    householdGoalsMonthlyByYear: [],
    householdGoalEnds: [],
    householdIncluded: false,
    expenseDriftPct: null,
    expensesOverridden: false,
    safetyRelease: null,
    ...over,
  };
}

function Hider() {
  const { hideAmounts } = useAmountVisibility();
  return <button onClick={hideAmounts}>Hide amounts</button>;
}

function renderLine(onOpen?: () => void) {
  api.getPlannerSettings.mockResolvedValue(WITH_ASSUMPTIONS);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <AmountVisibilityProvider>
        <Hider />
        <FreedomSummaryLine
          planner={plannerValues()}
          snapshot={SNAPSHOT}
          onOpen={onOpen}
        />
      </AmountVisibilityProvider>
    </QueryClientProvider>
  );
}

beforeEach(() => {
  window.localStorage.clear();
  api.getScenarios.mockResolvedValue([]);
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe('FreedomSummaryLine', () => {
  it('shows the projection sentence and links to the plan', async () => {
    renderLine();
    expect(await screen.findByText(/On track for/)).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Open your plan' })
    ).toHaveAttribute('href', '/dashboard/plan');
  });

  it('opens the projection in place when given a handler', async () => {
    const onOpen = vi.fn();
    renderLine(onOpen);
    await screen.findByText(/On track for/);
    expect(screen.queryByRole('link')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open your plan' }));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('leaks no progress or direction while amounts are hidden', async () => {
    renderLine();
    await screen.findByText(/On track for/);
    fireEvent.click(screen.getByRole('button', { name: 'Hide amounts' }));
    expect(screen.queryByText(/On track for/)).toBeNull();
    expect(screen.queryByText(/% of the way/)).toBeNull();
    expect(screen.getByText(HIDDEN_FINANCIAL_VALUE)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open your plan' })).toBeVisible();
  });
});

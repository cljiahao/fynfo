// @vitest-environment jsdom
import { InvestmentBreakdown } from '@/features/assets/components/investment-breakdown';
import { usePlannerValues } from '@/features/assets/hooks/use-planner-values';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@testing-library/jest-dom/vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  getSalaryRecords: vi.fn(),
  getExpenses: vi.fn(),
  getPlannerSettings: vi.fn(),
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
}));
vi.mock('@/features/household/actions/plan-actions', () => ({
  getHouseholdPlanInput: api.getHouseholdPlanInput,
}));
// Market data plays no part when there is nothing to split.
vi.mock('@/features/assets/hooks/use-investment-budgets', () => ({
  loadRatios: () => ({ rsp: 0, us: 0, sg: 0 }),
  loadCashAlloc: () => ({ sg: 0, us: 0 }),
  useInvestmentBudgets: () => ({ breakdown: {}, quarter: {}, holdings: [] }),
}));

const MESSAGE = 'Nothing to invest this month';

// The figures are handed over only once they exist, as the screens do.
function Harness({ onOpenPlan }: { onOpenPlan?: () => void }) {
  const values = usePlannerValues(undefined, true);
  return values === null ? (
    <p>No figures</p>
  ) : (
    <InvestmentBreakdown
      investmentAmount={values.investmentAmount}
      emergencyFundGoal={values.emergencyFundGoal}
      warChestGoal={values.warChestGoal}
      onOpenPlan={onOpenPlan}
    />
  );
}

function renderHarness(onOpenPlan?: () => void) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <Harness onOpenPlan={onOpenPlan} />
    </QueryClientProvider>
  );
}

beforeEach(() => {
  window.localStorage.clear();
  api.getSalaryRecords.mockResolvedValue([]);
  api.getExpenses.mockResolvedValue([]);
  api.getPlannerSettings.mockResolvedValue(null);
  api.getHouseholdPlanInput.mockResolvedValue(null);
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe('InvestmentBreakdown with nothing to invest', () => {
  it('says so and offers the monthly plan', async () => {
    const onOpenPlan = vi.fn();
    renderHarness(onOpenPlan);
    expect(await screen.findByText(MESSAGE)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open monthly plan' }));
    expect(onOpenPlan).toHaveBeenCalledTimes(1);
  });

  it('offers no button without a handler', async () => {
    renderHarness();
    expect(await screen.findByText(MESSAGE)).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('says nothing while loading', () => {
    api.getSalaryRecords.mockReturnValue(new Promise(() => {}));
    renderHarness();
    expect(screen.queryByText(MESSAGE)).toBeNull();
  });

  it('says nothing after a failed read', async () => {
    api.getSalaryRecords.mockRejectedValue(new Error('offline'));
    renderHarness();
    await waitFor(() => expect(api.getSalaryRecords).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByText(MESSAGE)).toBeNull();
    expect(screen.getByText('No figures')).toBeInTheDocument();
  });
});

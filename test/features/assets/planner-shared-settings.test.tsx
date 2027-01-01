// @vitest-environment jsdom
import { FreedomCard } from '@/features/assets/components/freedom-card';
import {
  SalaryPlanner,
  type PlannerValues,
} from '@/features/assets/components/salary-planner';
import { EMPTY_PLANNER_VALUES } from '@/features/assets/lib/planner-values';
import type { PlannerSettingsData } from '@/features/assets/types';
import {
  AmountVisibilityProvider,
  useAmountVisibility,
} from '@/features/privacy';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@testing-library/jest-dom/vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { salaryRow } from '../../helpers/salary-fixture';

const api = vi.hoisted(() => ({
  getSalaryRecords: vi.fn(),
  getExpenses: vi.fn(),
  getPlannerSettings: vi.fn(),
  upsertPlannerSettings: vi.fn(),
  saveFreedomAssumptions: vi.fn(),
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
  saveFreedomAssumptions: api.saveFreedomAssumptions,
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

const INITIAL: PlannerSettingsData = {
  emergencyMonths: 4,
  warChestMonths: 8,
  titheEnabled: false,
  tithePct: 10,
  allowanceEnabled: false,
  allowancePct: 5,
  expenseBufferPct: 0,
};
const PLANNER: PlannerValues = { ...EMPTY_PLANNER_VALUES, expenses: 2000 };

// Behaves like the table: a write changes only the fields it is given.
let stored: PlannerSettingsData;

function storeFreedom(next: {
  realReturnPct: number | null;
  withdrawalRatePct: number | null;
  targetYear: number | null;
}) {
  stored = {
    ...stored,
    freedomRealReturnPct: next.realReturnPct,
    freedomWithdrawalRatePct: next.withdrawalRatePct,
    freedomTargetYear: next.targetYear,
  };
  return true;
}

beforeEach(() => {
  window.localStorage.clear();
  stored = { ...INITIAL };
  api.getSalaryRecords.mockResolvedValue([salaryRow('2026-01', 5000, 0)]);
  api.getExpenses.mockResolvedValue([]);
  api.getHouseholdPlanInput.mockResolvedValue(null);
  api.getPlannerSettings.mockImplementation(async () => ({ ...stored }));
  api.upsertPlannerSettings.mockImplementation(
    async (data: PlannerSettingsData) => {
      stored = { ...stored, ...data };
    }
  );
  api.saveFreedomAssumptions.mockImplementation(async (next) =>
    storeFreedom(next)
  );
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

async function renderBoth(controls?: React.ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <AmountVisibilityProvider>
        {controls}
        <SalaryPlanner />
        <FreedomCard planner={PLANNER} snapshot={undefined} />
      </AmountVisibilityProvider>
    </QueryClientProvider>
  );
  await screen.findByLabelText('War chest months');
  await screen.findByRole('button', { name: 'Save assumptions' });
}

function changeWarChest() {
  fireEvent.change(screen.getByLabelText('War chest months'), {
    target: { value: '10' },
  });
}

function saveAssumptions() {
  fireEvent.change(screen.getByLabelText(/^Real return/), {
    target: { value: '4' },
  });
  fireEvent.change(screen.getByLabelText(/^Withdrawal rate/), {
    target: { value: '3.5' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save assumptions' }));
}

const autosaved = () =>
  waitFor(() => expect(api.upsertPlannerSettings).toHaveBeenCalled(), {
    timeout: 3000,
  });

function expectBothKept() {
  expect(stored).toMatchObject({
    warChestMonths: 10,
    freedomRealReturnPct: 4,
    freedomWithdrawalRatePct: 3.5,
  });
  for (const [payload] of api.upsertPlannerSettings.mock.calls) {
    expect(payload).not.toHaveProperty('freedomRealReturnPct');
  }
}

describe('plan and freedom settings', () => {
  it('keeps both when Freedom saves while the autosave is pending', async () => {
    await renderBoth();
    changeWarChest();
    saveAssumptions();
    await waitFor(() => expect(stored.freedomRealReturnPct).toBe(4));
    expect(api.upsertPlannerSettings).not.toHaveBeenCalled();

    await autosaved();
    expectBothKept();
    expect(screen.getByText(/Assumes 4% real return/)).toBeInTheDocument();
  });

  it('keeps both when the autosave lands while Freedom is still saving', async () => {
    let release = () => {};
    api.saveFreedomAssumptions.mockImplementation(async (next) => {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return storeFreedom(next);
    });
    await renderBoth();
    saveAssumptions();
    changeWarChest();
    await autosaved();
    await act(async () => release());

    expect(
      await screen.findByText(/Assumes 4% real return/)
    ).toBeInTheDocument();
    expectBothKept();
  });

  // The dividend settings belong to Freedom, so a planner save must not send
  // the values it loaded and undo a later change.
  it('autosaves without either dividend setting', async () => {
    stored = {
      ...stored,
      dividendSpendThresholdPct: 120,
      dividendSpendSharePct: 30,
    };
    await renderBoth();
    changeWarChest();
    await autosaved();

    for (const [payload] of api.upsertPlannerSettings.mock.calls) {
      expect(payload).not.toHaveProperty('dividendSpendThresholdPct');
      expect(payload).not.toHaveProperty('dividendSpendSharePct');
    }
    expect(stored).toMatchObject({
      warChestMonths: 10,
      dividendSpendThresholdPct: 120,
      dividendSpendSharePct: 30,
    });
  });

  it('disables Retry while amounts are hidden', async () => {
    function Hider() {
      const { hideAmounts } = useAmountVisibility();
      return <button onClick={hideAmounts}>Hide amounts</button>;
    }
    api.upsertPlannerSettings.mockRejectedValueOnce(new Error('offline'));
    await renderBoth(<Hider />);
    changeWarChest();
    const retry = await screen.findByRole(
      'button',
      { name: 'Retry' },
      { timeout: 3000 }
    );

    fireEvent.click(screen.getByRole('button', { name: 'Hide amounts' }));
    expect(retry).toBeDisabled();
  });

  it('says when an autosave fails, and Retry saves it', async () => {
    api.upsertPlannerSettings.mockRejectedValueOnce(new Error('offline'));
    await renderBoth();
    expect(screen.queryByText('Could not save')).toBeNull();
    changeWarChest();

    await screen.findByText('Could not save', {}, { timeout: 3000 });
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    await waitFor(() =>
      expect(screen.queryByText('Could not save')).toBeNull()
    );
    expect(api.upsertPlannerSettings).toHaveBeenCalledTimes(2);
    expect(stored.warChestMonths).toBe(10);
  });
});

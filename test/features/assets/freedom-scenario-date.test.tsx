// @vitest-environment jsdom
import { FreedomScenarioDate } from '@/features/assets/components/freedom-scenario-date';
import { useFreedomAssumptions } from '@/features/assets/hooks/use-freedom-inputs';
import type { FreedomInput } from '@/features/assets/lib/freedom-projection';
import {
  whatIfFreedomInput,
  type LiveFreedomBasis,
} from '@/features/assets/lib/scenario-plan';
import type { ScenarioPayload } from '@/features/assets/types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@testing-library/jest-dom/vitest';
import {
  act,
  cleanup,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  getPlannerSettings: vi.fn(),
  saveFreedomAssumptions: vi.fn(),
}));
vi.mock('@/features/assets/actions/planner-actions', () => ({
  getPlannerSettings: api.getPlannerSettings,
  saveFreedomAssumptions: api.saveFreedomAssumptions,
}));

const SETTINGS = {
  emergencyMonths: 6,
  warChestMonths: 6,
  titheEnabled: false,
  tithePct: 10,
  allowanceEnabled: false,
  allowancePct: 5,
  expenseBufferPct: 0,
};

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  api.saveFreedomAssumptions.mockResolvedValue(false);
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const SCENARIO: ScenarioPayload = {
  schemaVersion: 1,
  name: 'n',
  model: 'allocation-cpf-v2',
  currency: 'SGD',
  capturedAt: '2027-01-02T04:00:00.000Z',
  inputs: {
    salary: 8000,
    expenses: 3000,
    emergencyMonths: 6,
    warChestMonths: 6,
    titheEnabled: false,
    tithePctInput: 10,
    allowanceEnabled: false,
    allowancePctInput: 5,
    currentSavings: 100_000,
    currentBonds: 100_000,
  },
};

function withExpenses(expenses: number): ScenarioPayload {
  return { ...SCENARIO, inputs: { ...SCENARIO.inputs, expenses } };
}

/** A live plan identical to `plan`, so that it is the comparison point. */
function liveFor(
  plan: ScenarioPayload,
  over: Partial<FreedomInput> = {},
  householdIncluded = true
): LiveFreedomBasis {
  const basis: LiveFreedomBasis = {
    input: {
      now: new Date(2027, 0, 2),
      portfolio: 100_000,
      annualCost: 0,
      withdrawalRatePct: 3.5,
      realReturnPct: 4,
      returnSpreadPct: 1,
      targetYear: null,
      monthlyInvesting: 0,
      safetyRelease: null,
      householdGoalsToday: 0,
      householdGoalsMonthlyByYear: [],
      netMonthlyIncome: null,
      savingsMonthly: 0,
      dividendAvgMonthly: null,
      ...over,
    },
    goalsMonthly: 0,
    budgetsMonthly: 0,
    householdIncluded,
  };
  return { ...basis, input: whatIfFreedomInput(basis, plan) };
}

function line(scenario: ScenarioPayload, live: LiveFreedomBasis) {
  render(<FreedomScenarioDate scenario={scenario} live={live} />);
  return screen.queryByTestId('scenario-freedom-date');
}

describe('FreedomScenarioDate', () => {
  it('reads the same as the live date when nothing differs', () => {
    const shown = line(SCENARIO, liveFor(SCENARIO));
    expect(shown).toHaveTextContent(
      /What-if freedom date: [A-Z][a-z]{2} \d{4}, same as your live date/
    );
    expect(shown).toHaveTextContent(
      '(at 4% real return, 3.5% withdrawal rate)'
    );
    expect(
      screen.getByText("Uses today's portfolio, household and assumptions.")
    ).toBeInTheDocument();
  });

  it('counts the months later or earlier than the live date', () => {
    expect(line(withExpenses(3500), liveFor(SCENARIO))).toHaveTextContent(
      /, \d+ months later than your live date/
    );
    cleanup();
    expect(line(withExpenses(2500), liveFor(SCENARIO))).toHaveTextContent(
      /, \d+ months earlier than your live date/
    );
  });

  it('shows both dates when only one side is not reached', () => {
    expect(line(withExpenses(9000), liveFor(SCENARIO))).toHaveTextContent(
      /not reached within 60 years; your live date: [A-Z][a-z]{2} \d{4}/
    );
    cleanup();
    expect(line(SCENARIO, liveFor(withExpenses(9000)))).toHaveTextContent(
      /[A-Z][a-z]{2} \d{4}; your live date: not reached within 60 years/
    );
  });

  it('says already reached', () => {
    expect(
      line(SCENARIO, liveFor(SCENARIO, { portfolio: 5_000_000 }))
    ).toHaveTextContent('already reached, same as your live date');
  });

  it('gives no difference when the live plan has no projection', () => {
    const shown = line(SCENARIO, liveFor(withExpenses(0)));
    expect(shown).toHaveTextContent(
      /What-if freedom date: [A-Z][a-z]{2} \d{4}/
    );
    expect(shown).not.toHaveTextContent('your live date');
  });

  it('says household goals are left out as in the live date', () => {
    line(SCENARIO, liveFor(SCENARIO, {}, false));
    expect(
      screen.getByText('Household goals not included, as in your live date.')
    ).toBeInTheDocument();
  });

  it('renders nothing until assumptions are saved', () => {
    expect(
      line(SCENARIO, liveFor(SCENARIO, { realReturnPct: null }))
    ).toBeNull();
  });
});

describe('useFreedomAssumptions session override', () => {
  const next = { realReturnPct: 4, withdrawalRatePct: 3.5, targetYear: null };

  it('keeps saved values session-only while the columns are absent', async () => {
    api.getPlannerSettings.mockResolvedValue(SETTINGS);
    const { result } = renderHook(() => useFreedomAssumptions(), { wrapper });
    await waitFor(() => expect(api.getPlannerSettings).toHaveBeenCalled());
    expect(result.current.persisted).toBe(true);

    await act(() => result.current.save(next));
    await waitFor(() => expect(result.current.persisted).toBe(false));
    expect(result.current.assumptions).toEqual(next);
  });

  it('lets server values win once the refetch returns them', async () => {
    api.getPlannerSettings.mockResolvedValue(SETTINGS);
    const { result } = renderHook(() => useFreedomAssumptions(), { wrapper });
    await waitFor(() => expect(api.getPlannerSettings).toHaveBeenCalled());

    api.getPlannerSettings.mockResolvedValue({
      ...SETTINGS,
      freedomRealReturnPct: 5,
      freedomWithdrawalRatePct: 4,
    });
    await act(() => result.current.save(next));
    await waitFor(() =>
      expect(result.current.assumptions.realReturnPct).toBe(5)
    );
    expect(result.current.persisted).toBe(true);
    expect(result.current.assumptions.withdrawalRatePct).toBe(4);
  });
});

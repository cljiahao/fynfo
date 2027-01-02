// @vitest-environment jsdom
import { usePlannerValues } from '@/features/assets';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { salaryRow } from '../../helpers/salary-fixture';

const api = vi.hoisted(() => ({
  getSalaryRecords: vi.fn(),
  getExpenses: vi.fn(),
  getPlannerSettings: vi.fn(),
  upsertPlannerSettings: vi.fn(),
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
vi.mock('@/features/household/actions/plan-actions', () => ({
  getHouseholdPlanInput: api.getHouseholdPlanInput,
}));

const SNAPSHOT = {
  id: '2026-12',
  entries: [{ category: 'savings' as const, account: 'a', amount: 20000 }],
};
const SETTINGS = {
  emergencyMonths: 6,
  warChestMonths: 3,
  titheEnabled: false,
  tithePct: 10,
  allowanceEnabled: false,
  allowancePct: 5,
  expenseBufferPct: 0,
};
const never = () => new Promise(() => undefined);
const READY_HOUSEHOLD = {
  state: 'ready',
  isDefaultSplit: false,
  callerShares: { default: 0.5 },
  goals: [],
  budgets: [{ id: 'b1', monthlyAmount: 500, share: 0.5 }],
};

function newClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
}

function wrapper(client = newClient()) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
  };
}

beforeEach(() => {
  api.getSalaryRecords.mockResolvedValue([salaryRow('2026-01', 6000, 0)]);
  api.getExpenses.mockResolvedValue([]);
  api.getPlannerSettings.mockResolvedValue(SETTINGS);
  api.getHouseholdPlanInput.mockResolvedValue(READY_HOUSEHOLD);
});

afterEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
});

describe('usePlannerValues', () => {
  it('returns the figures once every input has loaded', async () => {
    const { result } = renderHook(() => usePlannerValues(SNAPSHOT, true), {
      wrapper: wrapper(),
    });
    expect(result.current).toBeNull();
    await waitFor(() => expect(result.current).not.toBeNull());
    expect(result.current).toMatchObject({
      netAfterCpf: 4800,
      householdIncluded: true,
      budgetsMonthly: 250,
      expenseBasis: 'avg12',
    });
  });

  it.each([
    ['2500', 2500, 'own'],
    // No history at all, so the 3-month figure cannot be trusted.
    ['avg3', 0, 'avg12'],
  ])('plans on %s as stored', async (stored, expenses, expenseBasis) => {
    window.localStorage.setItem('fynfo:planner-expenses-override', stored);
    const { result } = renderHook(() => usePlannerValues(SNAPSHOT, true), {
      wrapper: wrapper(),
    });
    await waitFor(() => expect(result.current).not.toBeNull());
    expect(result.current).toMatchObject({ expenses, expenseBasis });
  });

  it('stays null until the snapshot read has succeeded', async () => {
    const { result } = renderHook(() => usePlannerValues(undefined, false), {
      wrapper: wrapper(),
    });
    await waitFor(() => expect(api.getHouseholdPlanInput).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(result.current).toBeNull();
  });

  it('returns figures for an account with no snapshots once the read is ready', async () => {
    const { result } = renderHook(() => usePlannerValues(undefined, true), {
      wrapper: wrapper(),
    });
    await waitFor(() => expect(result.current).not.toBeNull());
    expect(result.current).toMatchObject({ netAfterCpf: 4800 });
  });

  it.each([
    ['salary', 'getSalaryRecords'],
    ['planner settings', 'getPlannerSettings'],
    ['expenses', 'getExpenses'],
    ['household plan', 'getHouseholdPlanInput'],
  ] as const)('stays null while %s is pending', async (_label, key) => {
    api[key].mockImplementation(never);
    const { result } = renderHook(() => usePlannerValues(SNAPSHOT, true), {
      wrapper: wrapper(),
    });
    await waitFor(() => expect(api[key]).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(result.current).toBeNull();
  });

  it('stays null when a required read fails', async () => {
    api.getExpenses.mockRejectedValue(new Error('boom'));
    const { result } = renderHook(() => usePlannerValues(SNAPSHOT, true), {
      wrapper: wrapper(),
    });
    await waitFor(() => expect(api.getExpenses).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(result.current).toBeNull();
  });

  it('treats a failed household read as unavailable', async () => {
    api.getHouseholdPlanInput.mockRejectedValue(new Error('boom'));
    const { result } = renderHook(() => usePlannerValues(SNAPSHOT, true), {
      wrapper: wrapper(),
    });
    await waitFor(() => expect(result.current).not.toBeNull());
    expect(result.current).toMatchObject({
      householdIncluded: false,
      budgetsMonthly: 0,
      goalsMonthly: 0,
    });
  });

  it('keeps the figures while a failed household read is tried again', async () => {
    api.getHouseholdPlanInput.mockRejectedValueOnce(new Error('boom'));
    api.getHouseholdPlanInput.mockImplementation(never);
    const client = newClient();
    const { result } = renderHook(() => usePlannerValues(SNAPSHOT, true), {
      wrapper: wrapper(client),
    });
    await waitFor(() => expect(result.current).not.toBeNull());

    act(() => void client.refetchQueries());
    await waitFor(() =>
      expect(api.getHouseholdPlanInput).toHaveBeenCalledTimes(2)
    );
    expect(result.current).toMatchObject({ householdIncluded: false });
  });

  it('keeps returning values when a background refetch fails with cached data', async () => {
    const client = newClient();
    const { result } = renderHook(() => usePlannerValues(SNAPSHOT, true), {
      wrapper: wrapper(client),
    });
    await waitFor(() => expect(result.current).not.toBeNull());
    api.getSalaryRecords.mockRejectedValue(new Error('boom'));
    api.getPlannerSettings.mockRejectedValue(new Error('boom'));
    api.getExpenses.mockRejectedValue(new Error('boom'));
    api.getHouseholdPlanInput.mockRejectedValue(new Error('boom'));
    await act(async () => {
      await client.refetchQueries();
    });
    expect(api.getExpenses.mock.calls.length).toBeGreaterThan(1);
    expect(result.current).not.toBeNull();
  });

  it('keeps the same reference across re-renders with unchanged data', async () => {
    const { result, rerender } = renderHook(
      () => usePlannerValues(SNAPSHOT, true),
      {
        wrapper: wrapper(),
      }
    );
    await waitFor(() => expect(result.current).not.toBeNull());
    const first = result.current;
    rerender();
    rerender();
    expect(result.current).toBe(first);
  });

  it('reads only and never writes planner settings', async () => {
    const { result } = renderHook(() => usePlannerValues(SNAPSHOT, true), {
      wrapper: wrapper(),
    });
    await waitFor(() => expect(result.current).not.toBeNull());
    expect(api.upsertPlannerSettings).not.toHaveBeenCalled();
  });
});

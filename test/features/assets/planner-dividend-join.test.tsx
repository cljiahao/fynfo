// @vitest-environment jsdom
import { DividendAllowanceSettings } from '@/features/assets/components/dividend-allowance-settings';
import { SalaryPlanner } from '@/features/assets/components/salary-planner';
import { AmountVisibilityProvider } from '@/features/privacy';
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
import { salaryRow } from '../../helpers/salary-fixture';

const api = vi.hoisted(() => ({
  getSalaryRecords: vi.fn(),
  getExpenses: vi.fn(),
  getHouseholdPlanInput: vi.fn(),
}));
const table = vi.hoisted(() => ({
  row: {} as Record<string, unknown>,
  upserts: [] as Record<string, unknown>[],
}));

// The planner actions are real, over a one-row table that, like PostgREST,
// changes only the columns a write names.
vi.mock('@/lib/action-guard', () => {
  const filtered = <T,>(result: T) => ({ eq: () => result });
  const supabase = {
    from: () => ({
      select: () =>
        filtered({
          maybeSingle: async () => ({ data: { ...table.row }, error: null }),
        }),
      upsert: async (payload: Record<string, unknown>) => {
        table.upserts.push(payload);
        Object.assign(table.row, payload);
        return { error: null };
      },
      update: (columns: Record<string, unknown>) =>
        filtered({
          select: async () => {
            Object.assign(table.row, columns);
            return { data: [{ id: 'row' }], error: null };
          },
        }),
    }),
  };
  const context = async () => ({ userId: 'user', supabase });
  return { requireDbContext: context, requireActionContext: context };
});
vi.mock('@/features/salary/actions/salary-actions', () => api);
vi.mock('@/features/expenses/actions/expense-actions', () => api);
vi.mock('@/features/household/actions/plan-actions', () => api);

const THRESHOLD = 'Dividend allowance starts at coverage';
const SHARE = 'Share of dividends above it';

beforeEach(() => {
  window.localStorage.clear();
  table.upserts = [];
  table.row = {
    emergency_months: 3,
    war_chest_months: 9,
    tithe_enabled: true,
    tithe_pct: 10,
    allowance_enabled: false,
    allowance_pct: 5,
    expense_buffer_pct: 0,
    insurance_pct: 5,
    dividend_spend_threshold_pct: 25,
    dividend_spend_share_pct: 50,
  };
  api.getSalaryRecords.mockResolvedValue([salaryRow('2026-01', 6000, 0)]);
  api.getExpenses.mockResolvedValue([]);
  api.getHouseholdPlanInput.mockResolvedValue(null);
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe('dividend settings beside the planner', () => {
  it('survive a planner autosave made after they are saved', async () => {
    const client = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });
    // Both Home tabs stay mounted once visited, so the planner's form state
    // predates the save.
    render(
      <QueryClientProvider client={client}>
        <AmountVisibilityProvider>
          <SalaryPlanner snapshot={{ id: '2026-10', entries: [] }} />
          <DividendAllowanceSettings />
        </AmountVisibilityProvider>
      </QueryClientProvider>
    );
    await screen.findByText('You can invest each month');
    await waitFor(() =>
      expect(screen.getByLabelText(THRESHOLD)).toHaveValue(25)
    );

    fireEvent.change(screen.getByLabelText(THRESHOLD), {
      target: { value: '40' },
    });
    fireEvent.change(screen.getByLabelText(SHARE), {
      target: { value: '70' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Save dividend allowance' })
    );
    await waitFor(() =>
      expect(table.row.dividend_spend_threshold_pct).toBe(40)
    );

    fireEvent.change(screen.getByLabelText('War chest months'), {
      target: { value: '12' },
    });
    await waitFor(() => expect(table.upserts).toHaveLength(1), {
      timeout: 3000,
    });

    expect(Object.keys(table.upserts[0]!).join()).not.toMatch(/dividend/);
    expect(table.row).toMatchObject({
      war_chest_months: 12,
      dividend_spend_threshold_pct: 40,
      dividend_spend_share_pct: 70,
    });
  });
});

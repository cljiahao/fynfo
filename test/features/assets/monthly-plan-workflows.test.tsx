// @vitest-environment jsdom
import { InvestingTab } from '@/app/dashboard/(overview)/investing-tab';
import { MonthlyPlanTab } from '@/app/dashboard/(overview)/monthly-plan-tab';
import type { SnapshotData } from '@/features/assets';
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
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { salaryRow } from '../../helpers/salary-fixture';

const api = vi.hoisted(() => ({
  getSnapshots: vi.fn(),
  getSalaryRecords: vi.fn(),
  getPlannerSettings: vi.fn(),
  upsertPlannerSettings: vi.fn(),
  getExpenses: vi.fn(),
  getProfile: vi.fn(),
  getTrades: vi.fn(),
  getDividends: vi.fn(),
  fetchStockPrices: vi.fn(),
  fetchExchangeRate: vi.fn(),
  getHouseholdPlanInput: vi.fn(),
}));
vi.mock('@/features/assets/actions/snapshot-actions', () => api);
vi.mock('@/features/assets/actions/planner-actions', () => api);
vi.mock('@/features/household/actions/plan-actions', () => api);
vi.mock('@/features/salary/actions/salary-actions', () => api);
vi.mock('@/features/expenses/actions/expense-actions', () => api);
vi.mock('@/features/profile/actions/profile-actions', () => api);
vi.mock('@/features/equity/actions/equity-actions', () => api);
vi.mock('@/features/equity/actions/dividend-actions', () => api);
vi.mock('@/features/equity/actions/price-actions', () => api);
vi.mock('@/lib/recharts', () => {
  const Empty = () => null;
  return {
    CHART_AXIS_TICK_PROPS: {},
    CHART_TOOLTIP_PROPS: {},
    Cell: Empty,
    Bar: Empty,
    BarChart: Empty,
    LabelList: Empty,
    Legend: Empty,
    Line: Empty,
    LineChart: Empty,
    Pie: Empty,
    PieChart: Empty,
    ReferenceLine: Empty,
    ResponsiveContainer: Empty,
    Tooltip: Empty,
    XAxis: Empty,
    YAxis: Empty,
  };
});
vi.mock('@/lib/action-guard', () => ({ requireActionContext: vi.fn() }));

const snapshot: SnapshotData = {
  id: '2026-01',
  entries: [
    { category: 'savings', account: 'Bank', amount: 10000 },
    { category: 'bonds', account: 'Bonds', amount: 5000 },
  ],
};

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  api.getSnapshots.mockResolvedValue([snapshot]);
  api.getSalaryRecords.mockResolvedValue([salaryRow('2026-01', 5000, 0)]);
  api.getPlannerSettings.mockResolvedValue(null);
  api.getExpenses.mockResolvedValue([]);
  api.getProfile.mockResolvedValue(null);
  api.getTrades.mockResolvedValue([]);
  api.getDividends.mockResolvedValue([]);
  api.fetchExchangeRate.mockResolvedValue(1.3);
  api.fetchStockPrices.mockResolvedValue({});
  api.upsertPlannerSettings.mockResolvedValue(undefined);
  api.getHouseholdPlanInput.mockResolvedValue(null);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function newClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, retryDelay: 0, staleTime: 300000 },
    },
  });
}

function renderPlan(client = newClient()) {
  render(
    <QueryClientProvider client={client}>
      <MonthlyPlanTab />
      <InvestingTab onOpenPlan={() => {}} />
    </QueryClientProvider>
  );
  return client;
}

function getAllocationInput(ticker: string, market: string) {
  const trigger = screen.getByText(market).closest('button')!;
  if (trigger.getAttribute('aria-expanded') === 'false')
    fireEvent.click(trigger);
  return screen
    .getByText(ticker)
    .closest('tr')!
    .querySelector<HTMLInputElement>('input')!;
}

it('edits the planner and shows the investment breakdown beside it', async () => {
  renderPlan();
  expect(await screen.findByText('You can invest each month')).toBeTruthy();
  expect(screen.queryByText('Plan income')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /^Expenses/ }));
  fireEvent.click(screen.getByRole('radio', { name: /My own figure/ }));
  fireEvent.change(screen.getByLabelText('Monthly expenses'), {
    target: { value: '1000' },
  });
  expect(screen.getByRole('button', { name: /^Expenses/ })).toHaveTextContent(
    'Your own figure'
  );
  expect(
    screen.getByRole('progressbar', { name: 'Emergency fund' })
  ).toBeTruthy();
  expect(await screen.findByText('Investment Breakdown')).toBeTruthy();
});

it('keeps planner inputs unavailable after an upstream error and restores calculated amounts on retry', async () => {
  api.getExpenses.mockRejectedValue(new Error('offline'));
  renderPlan();
  // The planner and the breakdown each offer one; either reads the same data.
  const [retryButton] = await screen.findAllByRole('button', { name: 'Retry' });
  api.getExpenses.mockResolvedValue([]);
  fireEvent.click(retryButton);
  expect(await screen.findByText('You can invest each month')).toBeTruthy();
  const income = screen.getByTestId('planner-salary');
  expect(income).toHaveTextContent('Salary $5,000.00');
  expect(income).toHaveTextContent('take-home $4,000.00');
  await waitFor(() =>
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull()
  );
});

const holdings = [
  {
    id: 'sg',
    date: '2026-01-01',
    broker: 'Broker',
    ticker: 'DBS',
    action: 'buy',
    shares: 100,
    price: 10,
    fees: 0,
  },
  {
    id: 'us',
    date: '2026-01-01',
    broker: 'Broker',
    ticker: 'AAPL',
    action: 'buy',
    shares: 10,
    price: 100,
    fees: 0,
  },
];

async function renderPlanWithHoldings() {
  api.getTrades.mockResolvedValue(holdings);
  api.fetchStockPrices.mockResolvedValue({
    DBS: { price: 12, currency: 'SGD' },
    AAPL: { price: 110, currency: 'USD' },
  });
  const client = renderPlan();
  await screen.findByText('SG Stocks');
  return client;
}

it('connects calculated market budgets to real ticker allocation edits without persisting sensitive targets', async () => {
  localStorage.setItem('fynfo-allocations', JSON.stringify({ DBS: 90 }));
  await renderPlanWithHoldings();
  const sgInput = getAllocationInput('DBS', 'SG Stocks');
  expect(sgInput.value).toBe('');
  fireEvent.change(sgInput, { target: { value: '100' } });
  expect(screen.getAllByText('100%').length).toBeGreaterThan(0);
  const usInput = getAllocationInput('AAPL', 'US Stocks');
  fireEvent.change(usInput, { target: { value: '50' } });
  expect(screen.getByText('50%')).toBeTruthy();
  expect(localStorage.getItem('fynfo-allocations')).toBeNull();
  expect(api.fetchStockPrices).toHaveBeenCalledWith(
    ['DBS', 'AAPL'],
    expect.anything()
  );
});

it('keeps the planner and allocation edits on screen when an expense refetch fails', async () => {
  const client = await renderPlanWithHoldings();
  fireEvent.change(getAllocationInput('DBS', 'SG Stocks'), {
    target: { value: '100' },
  });
  api.getExpenses.mockRejectedValue(new Error('offline'));
  await act(() => client.invalidateQueries({ queryKey: ['expenses'] }));
  await waitFor(() =>
    expect(client.getQueryState(['expenses'])?.status).toBe('error')
  );
  expect(screen.getByText('You can invest each month')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  expect(getAllocationInput('DBS', 'SG Stocks').value).toBe('100');
});

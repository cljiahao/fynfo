// @vitest-environment jsdom
import { DashboardOverview } from '@/app/dashboard/(overview)/dashboard-overview';
import DashboardOverviewPage from '@/app/dashboard/(overview)/page';
import { Providers } from '@/components/layout/providers';
import * as calculations from '@/features/assets/lib/calculations';
import { OverviewPrefetch } from '@/features/overview';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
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
// No test here asserts chart output; rendering real recharts dominates runtime under coverage.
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
// UI fixtures use the actual cohort action; boundary security is tested separately.
vi.mock('@/lib/action-guard', () => ({ requireActionContext: vi.fn() }));
beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  api.getSnapshots.mockResolvedValue([
    {
      id: '2026-01',
      entries: [
        { category: 'savings', account: 'Bank', amount: 10000 },
        { category: 'bonds', account: 'Bonds', amount: 5000 },
      ],
    },
  ]);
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

async function getPrefetchedOverview() {
  const page = await DashboardOverviewPage({
    searchParams: Promise.resolve({}),
  });
  expect(page.type).toBe(OverviewPrefetch);
  return OverviewPrefetch(page.props);
}
it('calculates the high-level asset total only for the latest snapshot', async () => {
  const total = vi.spyOn(calculations, 'calculateTotal');
  api.getSnapshots.mockResolvedValue(
    Array.from({ length: 100 }, (_, index) => ({
      id: String(index).padStart(3, '0'),
      entries: [
        { category: 'savings', account: 'Bank', amount: (index + 1) * 100 },
      ],
    }))
  );
  render(<Providers>{await getPrefetchedOverview()}</Providers>);
  expect(await screen.findByText('Total Assets')).toBeTruthy();
  expect(screen.getAllByText('$10,000')).toHaveLength(1);
  expect(screen.queryByText('Savings Change')).toBeNull();
  expect(total).toHaveBeenCalled();
  expect(total.mock.calls.every(([entries]) => entries[0].amount >= 9900)).toBe(
    true
  );
});

it('keeps assets pending without zero cards while the salary row is ready', async () => {
  let resolveSnapshots!: (value: []) => void;
  api.getSnapshots.mockReturnValue(
    new Promise<[]>((resolve) => {
      resolveSnapshots = resolve;
    })
  );
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, retryDelay: 0 } },
  });
  render(
    <QueryClientProvider client={client}>
      <DashboardOverview />
    </QueryClientProvider>
  );
  expect(await screen.findByText('Salary')).toBeTruthy();
  expect(screen.getByRole('status', { name: 'Loading assets' })).toBeTruthy();
  expect(screen.queryByText('Total Assets')).toBeNull();
  expect(screen.queryByText('Investment Breakdown')).toBeNull();
  expect(api.getTrades).not.toHaveBeenCalled();
  resolveSnapshots([]);
  expect(await screen.findByText('Total Assets')).toBeTruthy();
  expect(screen.queryByRole('status', { name: 'Loading assets' })).toBeNull();
});

it('retries a failed snapshot read without displaying an empty asset summary', async () => {
  api.getSnapshots
    .mockRejectedValueOnce(new Error('private database detail'))
    .mockResolvedValue([]);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, retryDelay: 0 } },
  });
  render(
    <QueryClientProvider client={client}>
      <DashboardOverview />
    </QueryClientProvider>
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('Total Assets')).toBeTruthy();
  expect(api.getSnapshots).toHaveBeenCalledTimes(2);
  expect(screen.queryByText('private database detail')).toBeNull();
});

it('keeps a failed salary summary unavailable while loaded assets remain visible', async () => {
  api.getSalaryRecords
    .mockRejectedValueOnce(new Error('private salary detail'))
    .mockResolvedValue([]);
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, retryDelay: 0, staleTime: 300000 },
    },
  });
  render(
    <QueryClientProvider client={client}>
      <DashboardOverview />
    </QueryClientProvider>
  );
  const retry = await screen.findByRole('button', { name: 'Try again' });
  expect(screen.getByText('Total Assets')).toBeTruthy();
  expect(screen.queryByText('Salary')).toBeNull();
  expect(screen.queryByText('Investment Breakdown')).toBeNull();
  expect(screen.queryByText('private salary detail')).toBeNull();
  fireEvent.click(retry);
  expect(await screen.findByText('Salary')).toBeTruthy();
  expect(api.getSalaryRecords).toHaveBeenCalledTimes(2);
});

it('composes one tab-less scroll and hydrates all four server datasets without refetching on mount', async () => {
  const page = await getPrefetchedOverview();
  render(<Providers>{page}</Providers>);
  expect(await screen.findByText('Salary')).toBeTruthy();
  expect(screen.getAllByText('$15,000')).toHaveLength(1);
  expect(screen.getByText('Review last month')).toBeTruthy();
  expect(screen.queryByText('Investment Breakdown')).toBeNull();
  const buttons = screen.getAllByRole('button').map((b) => b.textContent);
  expect(buttons).not.toContain('Overview');
  expect(buttons).not.toContain('Investments');
  expect(buttons).not.toContain('Review month');
  expect(screen.queryByRole('link', { name: 'Add Snapshot' })).toBeNull();
  for (const read of [
    api.getSnapshots,
    api.getSalaryRecords,
    api.getPlannerSettings,
    api.getExpenses,
  ])
    expect(read).toHaveBeenCalledOnce();
});

it('links the Add menu to Wealth dialogs and the current salary and expense pages', async () => {
  render(<Providers>{await getPrefetchedOverview()}</Providers>);
  await screen.findByText('Salary');
  await userEvent.click(screen.getByRole('button', { name: /^Add$/ }));
  const hrefs = Object.fromEntries(
    screen
      .getAllByRole('menuitem')
      .map((item) => [item.textContent, item.getAttribute('href')])
  );
  expect(hrefs).toEqual({
    Snapshot: '/dashboard/wealth?add=snapshot',
    Expense: '/dashboard/spending?add=manual',
    Salary: '/dashboard/income?add=record',
    Trade: '/dashboard/wealth?add=trade',
  });
});

it('shows the freedom card from headless planner values without mounting the planner', async () => {
  render(<Providers>{await getPrefetchedOverview()}</Providers>);
  await screen.findByText('Salary');
  expect(await screen.findByText(/freedom/i)).toBeTruthy();
  expect(screen.queryByText('Gross Salary')).toBeNull();
});

it('still shows the freedom card for an account with salary but no snapshots', async () => {
  api.getSnapshots.mockResolvedValue([]);
  render(<Providers>{await getPrefetchedOverview()}</Providers>);
  expect(await screen.findByText(/freedom/i)).toBeTruthy();
});

it('shows the onboarding checklist when all prefetched datasets are empty', async () => {
  api.getSnapshots.mockResolvedValue([]);
  api.getSalaryRecords.mockResolvedValue([]);
  render(<Providers>{await getPrefetchedOverview()}</Providers>);
  expect(
    await screen.findByRole('link', { name: 'Add your first snapshot' })
  ).toBeTruthy();
});

it('reviews a selected month using existing records and hides failed review totals', async () => {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, retryDelay: 0, staleTime: 300000 },
    },
  });
  render(
    <QueryClientProvider client={client}>
      <DashboardOverview />
    </QueryClientProvider>
  );
  await screen.findByText('Salary');
  fireEvent.click(screen.getByRole('button', { name: 'Open review' }));
  fireEvent.change(screen.getByLabelText('Month'), {
    target: { value: '2026-01' },
  });
  expect(screen.getByText('Asset change from 2025-12')).toBeTruthy();
  expect(screen.getByText('Needs both snapshots')).toBeTruthy();
  expect(
    screen.queryByRole('link', { name: 'Add your first snapshot' })
  ).toBeNull();
  api.getExpenses.mockRejectedValue(new Error('private expense details'));
  await client.invalidateQueries({ queryKey: ['expenses'] });
  const retry = await screen.findByRole('button', {
    name: 'Retry monthly review',
  });
  expect(screen.queryByText('Recorded gross income')).toBeNull();
  api.getExpenses.mockResolvedValue([]);
  fireEvent.click(retry);
  expect(await screen.findByText('Recorded gross income')).toBeTruthy();
  expect(screen.queryByText('private expense details')).toBeNull();
});

it('shows a visible retry when planner settings fail so the freedom card is not silently missing', async () => {
  api.getPlannerSettings
    .mockRejectedValueOnce(new Error('private settings detail'))
    .mockResolvedValue(null);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, retryDelay: 0 } },
  });
  render(
    <QueryClientProvider client={client}>
      <DashboardOverview />
    </QueryClientProvider>
  );
  expect(
    await screen.findByText('Freedom projection unavailable')
  ).toBeTruthy();
  expect(screen.queryByText('private settings detail')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  await waitFor(() =>
    expect(screen.queryByText('Freedom projection unavailable')).toBeNull()
  );
  expect(api.getPlannerSettings.mock.calls.length).toBeGreaterThan(1);
});

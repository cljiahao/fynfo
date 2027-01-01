// @vitest-environment jsdom
import { DashboardOverview } from '@/app/dashboard/(overview)/dashboard-overview';
import DashboardLoading from '@/app/dashboard/(overview)/loading';
import { EXPENSES_OVERRIDE_STORAGE_KEY } from '@/features/assets/hooks/use-expenses-override';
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
import { useSyncExternalStore } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { salaryRow } from '../helpers/salary-fixture';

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
const nav = vi.hoisted(() => ({
  listeners: new Set<() => void>(),
  push: vi.fn(),
  replace: vi.fn(),
  refresh: vi.fn(),
}));
// Next keeps useSearchParams in step with the History API; model that.
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => nav,
  useSearchParams: () =>
    new URLSearchParams(
      useSyncExternalStore(
        (listener) => {
          nav.listeners.add(listener);
          return () => nav.listeners.delete(listener);
        },
        () => window.location.search
      )
    ),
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
vi.mock('@/lib/action-guard', () => ({ requireActionContext: vi.fn() }));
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

const FIVE_READS = [
  api.getSnapshots,
  api.getSalaryRecords,
  api.getPlannerSettings,
  api.getExpenses,
  api.getHouseholdPlanInput,
];

const settings = {
  emergencyMonths: 3,
  warChestMonths: 6,
  titheEnabled: true,
  tithePct: 10,
  allowanceEnabled: false,
  allowancePct: 5,
  expenseBufferPct: 0,
  insurancePct: 0,
  freedomRealReturnPct: 4,
  freedomWithdrawalRatePct: 4,
};

let replaceState: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  const original = window.history.replaceState.bind(window.history);
  original(null, '', '/dashboard');
  replaceState = vi
    .spyOn(window.history, 'replaceState')
    .mockImplementation((...args) => {
      original(...args);
      nav.listeners.forEach((listener) => listener());
    });
  api.getSnapshots.mockResolvedValue([
    {
      id: '2026-01',
      entries: [{ category: 'savings', account: 'Bank', amount: 20000 }],
    },
  ]);
  api.getSalaryRecords.mockResolvedValue([salaryRow('2026-01', 5000, 0)]);
  api.getPlannerSettings.mockResolvedValue(settings);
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

function renderHome(query = '') {
  replaceState.mockClear();
  window.history.pushState(null, '', `/dashboard${query}`);
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, retryDelay: 0, staleTime: 300000 },
      mutations: { retry: false },
    },
  });
  render(
    <QueryClientProvider client={client}>
      <DashboardOverview />
    </QueryClientProvider>
  );
  return client;
}

const tab = (name: string) => screen.getByRole('button', { name });
const open = (name: string) => fireEvent.click(tab(name));
const expectOpen = (name: string) =>
  expect(tab(name)).toHaveAttribute('aria-pressed', 'true');

const breakdownLine = () => screen.getByText(/How your monthly/).textContent;
const freedomText = () =>
  screen.getByText(/Assumes 4% real return/).previousElementSibling!
    .textContent;

function typeExpenses(value: string) {
  const row = screen.getByRole('button', { name: /^Expenses/ });
  if (row.getAttribute('aria-expanded') === 'false') fireEvent.click(row);
  fireEvent.click(screen.getByRole('radio', { name: /My own figure/ }));
  fireEvent.change(screen.getByLabelText('Monthly expenses'), {
    target: { value },
  });
}

it('switches tabs through the History API without navigating or reading again', async () => {
  renderHome();
  await screen.findByText('At a glance');
  open('Monthly plan');
  await screen.findByText('You can invest each month');
  open('Investing');
  await screen.findByText(/How your monthly/);
  open('Freedom');
  await screen.findByText(/Assumes 4% real return/);
  open('Overview');

  expect(replaceState.mock.calls.map((call: unknown[]) => call[2])).toEqual([
    '/dashboard?view=plan',
    '/dashboard?view=investing',
    '/dashboard?view=freedom',
    '/dashboard',
  ]);
  for (const move of [nav.push, nav.replace, nav.refresh])
    expect(move).not.toHaveBeenCalled();
  for (const read of FIVE_READS) expect(read).toHaveBeenCalledOnce();
});

it('asks for trades only once Investing or Freedom is opened', async () => {
  renderHome('?view=plan');
  await screen.findByText('You can invest each month');
  expect(api.getTrades).not.toHaveBeenCalled();
  expect(screen.queryByText(/How your monthly/)).toBeNull();
  open('Investing');
  await screen.findByText(/How your monthly/);
  expect(api.getTrades).toHaveBeenCalled();
});

it.each([
  ['?view=plan', 'Monthly plan'],
  ['?view=investing', 'Investing'],
  ['?view=freedom', 'Freedom'],
  ['?view=nope', 'Overview'],
])('opens %s on %s', (query, name) => {
  renderHome(query);
  expectOpen(name);
});

it('follows the address when history moves', async () => {
  renderHome('?view=freedom');
  expectOpen('Freedom');
  await act(async () => {
    window.history.replaceState(null, '', '/dashboard');
  });
  expectOpen('Overview');
});

it('opens the plan from an empty breakdown', async () => {
  localStorage.setItem(EXPENSES_OVERRIDE_STORAGE_KEY, '9000');
  renderHome('?view=investing');
  expect(await screen.findByText('Nothing to invest this month')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Open monthly plan' }));
  expectOpen('Monthly plan');
  expect(nav.push).not.toHaveBeenCalled();
});

it('carries a new expenses figure to Investing and Freedom while they are open', async () => {
  renderHome('?view=investing');
  await screen.findByText(/How your monthly/);
  const before = breakdownLine();
  open('Freedom');
  await screen.findByText(/Assumes 4% real return/);
  const beforeFreedom = freedomText();
  open('Monthly plan');
  await screen.findByText('You can invest each month');

  typeExpenses('500');
  await waitFor(() => expect(breakdownLine()).not.toBe(before));
  expect(freedomText()).not.toBe(beforeFreedom);

  typeExpenses('9000');
  open('Investing');
  // The plan tab stays mounted behind this one and says the same.
  await waitFor(() =>
    expect(
      screen
        .getAllByText('Nothing to invest this month')
        .filter((element) => !element.closest('[hidden]'))
    ).toHaveLength(1)
  );
});

it('carries a plan setting to Investing once it saves', async () => {
  let stored = { ...settings };
  api.getPlannerSettings.mockImplementation(async () => ({ ...stored }));
  api.upsertPlannerSettings.mockImplementation(async (next) => {
    stored = { ...stored, ...next };
  });
  renderHome('?view=investing');
  await screen.findByText(/How your monthly/);
  const before = breakdownLine();
  open('Monthly plan');
  fireEvent.click(await screen.findByRole('button', { name: /^Tithe/ }));
  fireEvent.change(screen.getByLabelText('Tithe (% of take-home)'), {
    target: { value: '20' },
  });
  expect(breakdownLine()).toBe(before);
  await waitFor(() => expect(breakdownLine()).not.toBe(before), {
    timeout: 4000,
  });
});

it('never shows the empty breakdown while figures are loading', async () => {
  let resolveSalary!: (value: unknown[]) => void;
  api.getSalaryRecords.mockReturnValue(
    new Promise((resolve) => {
      resolveSalary = resolve;
    })
  );
  renderHome('?view=investing');
  expect(
    await screen.findByRole('status', { name: 'Loading investing' })
  ).toBeVisible();
  expect(screen.queryByText('Investment Breakdown')).toBeNull();
  await act(async () => resolveSalary([salaryRow('2026-01', 5000, 0)]));
  expect(await screen.findByText(/How your monthly/)).toBeVisible();
  expect(screen.queryByText('Nothing to invest this month')).toBeNull();
});

it.each([
  ['?view=plan', 'getSnapshots', 'You can invest each month'],
  ['?view=plan', 'getSalaryRecords', 'You can invest each month'],
  ['?view=plan', 'getPlannerSettings', 'You can invest each month'],
  ['?view=plan', 'getExpenses', 'You can invest each month'],
  ['?view=investing', 'getSnapshots', /How your monthly/],
  ['?view=investing', 'getSalaryRecords', /How your monthly/],
  ['?view=freedom', 'getPlannerSettings', /Assumes 4% real return/],
] as const)(
  'offers a retry on %s when %s fails',
  async (query, name, loadedText) => {
    const working = api[name].getMockImplementation()!;
    // Every attempt: some reads retry once on their own.
    api[name].mockRejectedValue(new Error('private database detail'));
    renderHome(query);
    const retry = await screen.findByRole('button', { name: 'Retry' });
    expect(screen.queryByText('Nothing to invest this month')).toBeNull();
    expect(screen.queryByText('private database detail')).toBeNull();
    api[name].mockImplementation(working);
    fireEvent.click(retry);
    expect(await screen.findByText(loadedText)).toBeVisible();
  }
);

it('keeps the tab cards when a background refetch fails', async () => {
  const client = renderHome('?view=plan');
  await screen.findByText('You can invest each month');
  open('Investing');
  await screen.findByText(/How your monthly/);
  open('Freedom');
  await screen.findByText(/Assumes 4% real return/);
  for (const read of FIVE_READS) read.mockRejectedValue(new Error('offline'));
  await act(() => client.invalidateQueries());
  // The query cache reports to its observers on a later tick.
  await waitFor(() =>
    expect(client.getQueryState(['expenses'])?.status).toBe('error')
  );
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
  expect(screen.getByText(/Assumes 4% real return/)).toBeVisible();
  open('Investing');
  expect(screen.getByText(/How your monthly/)).toBeVisible();
  open('Monthly plan');
  expect(screen.getByText('You can invest each month')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
});

it('reserves the tab row while Home loads', () => {
  const { container } = render(<DashboardLoading />);
  expect(container.querySelector('.border-b.pt-1')?.children).toHaveLength(4);
});

// @vitest-environment jsdom
import { DashboardNavbar } from '@/components/layout/dashboard-navbar';
import '@/features/search/components/record-search-task';
import { HydrationReady, PageHydrationProvider } from '@/lib/page-hydration';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';

const household = vi.hoisted(() => ({
  getHousehold: vi.fn(async (): Promise<unknown> => null),
}));
vi.mock('@/features/household/actions/household-actions', () => household);
const api = vi.hoisted(() => ({
  getSnapshots: vi.fn(async () => []),
  getSalaryRecords: vi.fn(async () => []),
  getExpenses: vi.fn(async () => []),
  getTrades: vi.fn(async () => []),
  getDividends: vi.fn(async () => []),
}));
vi.mock('@/features/assets/actions/snapshot-actions', () => api);
vi.mock('@/features/salary/actions/salary-actions', () => api);
vi.mock('@/features/expenses/actions/expense-actions', () => api);
vi.mock('@/features/equity/actions/equity-actions', () => api);
vi.mock('@/features/equity/actions/dividend-actions', () => api);
const route = vi.hoisted(() => ({ pathname: '/dashboard' }));
vi.mock('next/navigation', () => ({ usePathname: () => route.pathname }));

let client: QueryClient;
afterEach(() => {
  cleanup();
  client.clear();
  vi.clearAllMocks();
  route.pathname = '/dashboard';
});
function mountNavbar() {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <DashboardNavbar />
    </QueryClientProvider>
  );
}
it('keeps the closed navbar from reading financial histories', () => {
  mountNavbar();
  for (const read of Object.values(api)) expect(read).not.toHaveBeenCalled();
});
it('closes and resets search on pathname changes without clearing financial history', async () => {
  const view = mountNavbar();
  await userEvent.click(screen.getByRole('button', { name: 'Search records' }));
  const input = await screen.findByLabelText('Search your records');
  await userEvent.type(input, 'Synthetic private term');
  client.setQueryData(['retained-history'], ['Synthetic retained']);
  route.pathname = '/dashboard/wealth';
  view.rerender(
    <QueryClientProvider client={client}>
      <DashboardNavbar />
    </QueryClientProvider>
  );
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(client.getQueryData(['retained-history'])).toEqual([
    'Synthetic retained',
  ]);
  await userEvent.click(screen.getByRole('button', { name: 'Search records' }));
  expect(await screen.findByLabelText('Search your records')).toHaveValue('');
});
it('opens an explicit personal record search rather than duplicating navigation links', async () => {
  mountNavbar();
  await userEvent.click(
    screen.getAllByRole('button', { name: 'Search records' })[0]
  );
  expect(
    screen.getByRole('dialog', { name: 'Search records' })
  ).toBeInTheDocument();
  expect(
    await screen.findByRole('textbox', { name: 'Search your records' })
  ).toBeInTheDocument();
});
it('shows exactly Home, Spending, Wealth, Income and Plan without a household', async () => {
  mountNavbar();
  const names = screen
    .getAllByRole('link')
    .map((link) => link.textContent)
    .filter((text) => text !== 'Fynfo');
  expect(names).toEqual(['Home', 'Spending', 'Wealth', 'Income']);
  await Promise.resolve();
  expect(screen.queryByRole('link', { name: 'Household' })).toBeNull();
});
it('adds Household only once the user is in a household', async () => {
  household.getHousehold.mockResolvedValueOnce({ id: 'h1' });
  mountNavbar();
  const link = await screen.findByRole('link', { name: 'Household' });
  expect(link).toHaveAttribute('href', '/dashboard/household');
});
it('reads the household only once the page has hydrated', async () => {
  household.getHousehold.mockResolvedValueOnce({ id: 'h1' });
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const tree = (ready: boolean) => (
    <QueryClientProvider client={client}>
      <PageHydrationProvider>
        <DashboardNavbar />
        {ready ? <HydrationReady /> : null}
      </PageHydrationProvider>
    </QueryClientProvider>
  );
  const view = render(tree(false));
  await Promise.resolve();
  expect(household.getHousehold).not.toHaveBeenCalled();
  view.rerender(tree(true));
  expect(
    await screen.findByRole('link', { name: 'Household' })
  ).toBeInTheDocument();
});
it.each([
  ['/dashboard', 'Home'],
  ['/dashboard/spending', 'Spending'],
  ['/dashboard/spending/capture', 'Spending'],
  ['/dashboard/wealth', 'Wealth'],
  ['/dashboard/income', 'Income'],
])('marks %s as %s in desktop and mobile navigation', async (path, name) => {
  route.pathname = path;
  mountNavbar();
  const current = screen.getByRole('link', { name });
  expect(current).toHaveAttribute('aria-current', 'page');
  expect(screen.getAllByRole('link', { current: 'page' })).toHaveLength(1);
  await userEvent.click(
    screen.getByRole('button', { name: 'Open navigation menu' })
  );
  const mobile = within(
    screen.getByRole('navigation', { name: 'Mobile navigation' })
  );
  expect(mobile.getByRole('link', { name })).toHaveAttribute(
    'aria-current',
    'page'
  );
  await userEvent.click(mobile.getByRole('link', { name: 'Income' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

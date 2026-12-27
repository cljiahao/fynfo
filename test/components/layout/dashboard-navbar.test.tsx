// @vitest-environment jsdom
import { DashboardNavbar } from '@/components/layout/dashboard-navbar';
import { AmountVisibilityProvider } from '@/features/privacy';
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
// jsdom applies no stylesheet, so both widths' navigation is in the tree at once.
const bars = () => screen.getAllByRole('navigation', { name: 'Main' });
const labels = (bar: HTMLElement) =>
  within(bar)
    .getAllByRole('link')
    .map((link) => link.textContent);

function mountWith(props: Parameters<typeof DashboardNavbar>[0]) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <PageHydrationProvider>
        <DashboardNavbar {...props} />
      </PageHydrationProvider>
    </QueryClientProvider>
  );
}

it('offers one navigation per width, split at the same breakpoint', () => {
  mountNavbar();
  const [inline, bottom] = bars();
  expect(bars()).toHaveLength(2);
  expect(inline).toHaveClass('hidden', 'md:flex');
  expect(bottom).toHaveClass('fixed', 'bottom-0', 'md:hidden');
  expect(bottom).toHaveAttribute('data-bottom-bar');
});
it('gives each bottom bar link an icon, a label and a full-height target', () => {
  mountNavbar();
  const bottom = bars()[1];
  expect(bottom.querySelector('ul')).toHaveClass('h-14');
  for (const link of within(bottom).getAllByRole('link')) {
    expect(link).toHaveClass('h-full');
    expect(link.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(link.textContent).not.toBe('');
  }
});
it('orders brand, links, search, amounts, bell and account', () => {
  mountWith({
    notifications: <button>Fixture bell</button>,
    userMenu: <button>Fixture account</button>,
  });
  const order = Array.from(
    screen.getByRole('banner').querySelectorAll('a, button')
  ).map((el) => el.getAttribute('aria-label') ?? el.textContent);
  expect(order).toEqual([
    'Fynfo',
    'Home',
    'Spending',
    'Wealth',
    'Income',
    'Search records',
    'Hide amounts',
    'Fixture bell',
    'Fixture account',
  ]);
});
it('puts the hidden-amounts notice below the sticky bar, not inside it', async () => {
  client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <AmountVisibilityProvider>
        <DashboardNavbar />
      </AmountVisibilityProvider>
    </QueryClientProvider>
  );
  const toggle = screen.getByRole('button', { name: 'Hide amounts' });
  expect(toggle).toHaveClass('min-h-11', 'min-w-11');
  await userEvent.click(toggle);
  const notice = screen.getByRole('status');
  expect(notice.closest('header, .sticky')).toBeNull();
  expect(
    within(notice).getByRole('button', { name: 'Show amounts' })
  ).toBeInTheDocument();
});
it('has one record search', () => {
  mountNavbar();
  const triggers = screen.getAllByRole('button', { name: 'Search records' });
  expect(triggers).toHaveLength(1);
  expect(triggers[0]).toHaveClass('size-11');
});
it('shows exactly Home, Spending, Wealth and Income without a household', async () => {
  mountNavbar();
  await Promise.resolve();
  for (const bar of bars())
    expect(labels(bar)).toEqual(['Home', 'Spending', 'Wealth', 'Income']);
});
it('adds Household only once the user is in a household', async () => {
  household.getHousehold.mockResolvedValueOnce({ id: 'h1' });
  mountNavbar();
  const links = await screen.findAllByRole('link', { name: 'Household' });
  expect(links).toHaveLength(2);
  for (const link of links)
    expect(link).toHaveAttribute('href', '/dashboard/household');
});
it('holds the server answer until the browser has its own', async () => {
  household.getHousehold.mockResolvedValueOnce({ id: 'h1' });
  mountWith({ initialHouseholdMember: true });
  // Not hydrated, so nothing has been read; the fifth place is already there.
  expect(household.getHousehold).not.toHaveBeenCalled();
  for (const bar of bars()) expect(labels(bar)).toContain('Household');
});
it('drops a stale server answer once the read says there is no household', async () => {
  mountWith({ initialHouseholdMember: true });
  client.setQueryData(['household'], null);
  await vi.waitFor(() =>
    expect(screen.queryByRole('link', { name: 'Household' })).toBeNull()
  );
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
    await screen.findAllByRole('link', { name: 'Household' })
  ).toHaveLength(2);
});
it.each([
  ['/dashboard', 'Home'],
  ['/dashboard/spending', 'Spending'],
  ['/dashboard/expenses', 'Spending'],
  ['/dashboard/expenses/capture', 'Spending'],
  ['/dashboard/wealth', 'Wealth'],
  ['/dashboard/income', 'Income'],
])('marks %s as %s in both bars', (path, name) => {
  route.pathname = path;
  mountNavbar();
  for (const bar of bars()) {
    const current = within(bar).getAllByRole('link', { current: 'page' });
    expect(current.map((link) => link.textContent)).toEqual([name]);
  }
});

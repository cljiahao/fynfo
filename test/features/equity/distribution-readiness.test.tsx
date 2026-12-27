// @vitest-environment jsdom
import { DistributionsSection } from '@/features/equity/components/distributions-section';
import type { DividendData, EquityTradeData } from '@/features/equity/types';
import {
  AmountVisibilityProvider,
  useAmountVisibility,
} from '@/features/privacy';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  getDividends: vi.fn(),
  createDividend: vi.fn(),
  createDividends: vi.fn(),
  updateDividend: vi.fn(),
  deleteDividend: vi.fn(),
  fetchExchangeRate: vi.fn(),
  fetchDividends: vi.fn(),
  fetchStockPrices: vi.fn(),
}));
vi.mock('@/features/equity/actions/dividend-actions', () => api);
vi.mock('@/features/equity/actions/price-actions', () => api);
const trade: EquityTradeData = {
  id: 'synthetic-trade',
  date: '2026-01-01',
  broker: 'DBS Vickers',
  ticker: 'DBS',
  action: 'buy',
  shares: 100,
  price: 10,
  fees: 0,
  isCdp: true,
  isPO: false,
};
const dividend: DividendData = {
  id: 'synthetic-dividend',
  date: '2026-02-01',
  ticker: 'DBS',
  amount: 20,
  currency: 'SGD',
};
function mount(initial?: DividendData[]) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  if (initial) client.setQueryData(['equity-dividends'], initial);
  render(
    <QueryClientProvider client={client}>
      <DistributionsSection trades={[trade]} />
    </QueryClientProvider>
  );
  return client;
}
const figure = (label: string) =>
  screen.getByText(label, { selector: 'p' }).parentElement?.textContent;
const paid = (id: string, date: string, extra?: Partial<DividendData>) => ({
  ...dividend,
  id,
  date,
  ...extra,
});
beforeEach(() => {
  vi.resetAllMocks();
  api.fetchExchangeRate.mockResolvedValue(1.3);
  api.fetchDividends.mockResolvedValue({ points: [] });
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    value: vi.fn(),
    configurable: true,
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('does not invent empty history or zero yield while distributions are pending', async () => {
  let resolve!: (rows: DividendData[]) => void;
  api.getDividends.mockReturnValue(
    new Promise<DividendData[]>((done) => {
      resolve = done;
    })
  );
  mount();
  expect(screen.queryByText('No dividends recorded yet')).toBeNull();
  expect(screen.queryByText('By stock')).toBeNull();
  expect(
    screen.getByRole('status', { name: 'Loading dividends' })
  ).toBeTruthy();
  expect(
    (screen.getByRole('button', { name: 'Scan' }) as HTMLButtonElement).disabled
  ).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Add' }));
  expect(screen.getByRole('heading', { name: 'Add Dividend' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  resolve([dividend]);
  await waitFor(() => expect(figure('All time')).toBe('All time$20'));
  expect(screen.getByText('By stock')).toBeTruthy();
});

it('offers retry on failed history without exposing private detail or zero values', async () => {
  api.getDividends
    .mockRejectedValueOnce(new Error('private database detail'))
    .mockResolvedValueOnce([dividend]);
  mount();
  expect(
    await screen.findByRole('alert', { name: 'Couldn’t load dividends' })
  ).toBeTruthy();
  expect(screen.queryByText('No dividends recorded yet')).toBeNull();
  expect(screen.queryByText('By stock')).toBeNull();
  expect(screen.queryByText('private database detail')).toBeNull();
  expect(
    (screen.getByRole('button', { name: 'Scan' }) as HTMLButtonElement).disabled
  ).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await waitFor(() => expect(figure('All time')).toBe('All time$20'));
});

it('shows one empty state for a successful empty history', async () => {
  api.getDividends.mockResolvedValue([]);
  mount();
  expect(await screen.findByText('No dividends recorded yet')).toBeTruthy();
  for (const heading of ['All time', 'By year', 'By stock', 'Payments'])
    expect(screen.queryByText(heading)).toBeNull();
  expect(
    (screen.getByRole('button', { name: 'Scan' }) as HTMLButtonElement).disabled
  ).toBe(false);
});

it('withholds cached figures on background failure and closes an unverified scan', async () => {
  api.getDividends
    .mockResolvedValueOnce([dividend])
    .mockRejectedValueOnce(new Error('synthetic read failure'))
    .mockResolvedValueOnce([dividend]);
  const client = mount([dividend]);
  await waitFor(() => expect(api.getDividends).toHaveBeenCalledOnce());
  await waitFor(() => expect(figure('All time')).toBe('All time$20'));
  fireEvent.click(screen.getByRole('button', { name: 'Scan' }));
  expect(await screen.findByRole('dialog')).toBeTruthy();
  await client.refetchQueries({ queryKey: ['equity-dividends'] });
  expect(
    await screen.findByRole('alert', { name: 'Couldn’t load dividends' })
  ).toBeTruthy();
  expect(screen.queryByText('All time')).toBeNull();
  expect(screen.queryByText('By stock')).toBeNull();
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await screen.findByText('All time');
  expect(screen.queryByRole('dialog')).toBeNull();
});

// USD converts at 1.3: 120 + 130 in the last year, 1000 older, 5000 not yet paid.
const history: DividendData[] = [
  paid('recent', '2026-05-01', { amount: 120 }),
  paid('sold', '2026-04-01', {
    ticker: 'SOLD',
    amount: 100,
    currency: 'USD',
  }),
  paid('old', '2024-03-01', { amount: 1000 }),
  paid('future', '2026-09-01', { amount: 5000 }),
];
const today = () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-06-15T04:00:00Z'));
};

it('shows figures, years, stocks and payments in that order', async () => {
  today();
  api.getDividends.mockResolvedValue(history);
  mount();
  await waitFor(() =>
    expect(figure('Last 12 months')).toBe('Last 12 months$250')
  );
  expect(figure('Monthly average')).toBe('Monthly average$21');
  expect(figure('All time')).toBe('All time$1,250');
  const text = document.body.textContent ?? '';
  const order = [
    'Last 12 months',
    'Monthly average',
    'All time',
    'By year',
    'By stock',
    'Payments',
  ].map((heading) => text.indexOf(heading));
  expect(order).toEqual([...order].sort((a, b) => a - b));
  expect(order).not.toContain(-1);
  expect(text).toContain(
    'Yearly return: the last 12 months of dividends as a share of what you paid for the shares you hold.'
  );
});

it('puts the rate note behind an info button only when USD is converted', async () => {
  today();
  api.getDividends.mockResolvedValue(history);
  mount();
  const note = /Totals in SGD use today.s exchange rate/;
  const info = await screen.findByRole('button', {
    name: 'About these totals',
  });
  expect(screen.queryByText(note)).toBeNull();
  fireEvent.click(info);
  expect(screen.getByText(note)).toBeTruthy();
  cleanup();
  api.getDividends.mockResolvedValue([dividend]);
  mount();
  await screen.findByText('All time');
  expect(
    screen.queryByRole('button', { name: 'About these totals' })
  ).toBeNull();
});

it('hides figures and chart but keeps payments when the rate fails', async () => {
  api.fetchExchangeRate.mockRejectedValue(new Error('offline'));
  api.getDividends.mockResolvedValue(history);
  mount();
  expect(
    await screen.findByText(
      'Exchange rate unavailable. Totals and the chart are hidden; your payments are listed below.'
    )
  ).toBeTruthy();
  for (const gone of ['All time', 'Monthly average', 'By year'])
    expect(screen.queryByText(gone)).toBeNull();
  expect(
    screen.queryByRole('button', { name: 'About these totals' })
  ).toBeNull();
  expect(screen.getByText('US$100.00')).toBeTruthy();
});

it('names held stocks that paid nothing, alone when none paid', async () => {
  api.getDividends.mockResolvedValue([paid('old', '2001-01-01')]);
  const client = new QueryClient();
  const view = render(
    <QueryClientProvider client={client}>
      <DistributionsSection
        trades={[
          { ...trade, ticker: 'ZZZ' },
          { ...trade, id: 'a', ticker: 'AAA' },
        ]}
      />
    </QueryClientProvider>
  );
  expect(
    await screen.findByText('No dividends in the last 12 months: AAA, ZZZ.')
  ).toBeTruthy();
  expect(screen.queryByText('By stock')).toBeNull();
  expect(screen.queryByText('Yearly return')).toBeNull();
  view.unmount();
});

it('never says distribution in text or accessible names', async () => {
  api.getDividends.mockResolvedValue(history);
  mount();
  await screen.findByText('All time');
  fireEvent.click(screen.getByRole('button', { name: 'Add' }));
  expect(document.body.innerHTML.replace(/<[^>]*>/g, ' ')).not.toMatch(
    /istribution/
  );
  const names = [...document.querySelectorAll('[aria-label]')].map((node) =>
    node.getAttribute('aria-label')
  );
  expect(names.join(' ')).not.toMatch(/istribution/);
});

function Hide() {
  const { hideAmounts } = useAmountVisibility();
  return <button onClick={hideAmounts}>Hide</button>;
}

it('keeps every figure out of the page while amounts are hidden', async () => {
  today();
  api.getDividends.mockResolvedValue(history);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AmountVisibilityProvider>
        <Hide />
        <DistributionsSection trades={[trade]} />
      </AmountVisibilityProvider>
    </QueryClientProvider>
  );
  await screen.findByText('All time');
  expect(document.body.innerHTML).toContain('1,250');
  fireEvent.click(screen.getByText('Hide'));
  // 120.00 / 250 / 1,250 are payments and totals; 12.00% is the yearly return.
  for (const value of ['120.00', '$250', '$21', '1,250', '1,000', '12.00%'])
    expect(document.body.innerHTML).not.toContain(value);
  expect(screen.getByText('Dividend chart hidden')).toBeTruthy();
});

it.each([
  ['fails', () => Promise.reject(new Error('offline'))],
  ['is invalid', () => Promise.resolve(null)],
])(
  'shows a placeholder while the rate loads, then warns if it %s',
  async (_case, outcome) => {
    let settle!: () => void;
    api.fetchExchangeRate.mockReturnValue(
      new Promise<void>((done) => {
        settle = done;
      }).then(outcome)
    );
    api.getDividends.mockResolvedValue(history);
    mount();
    await screen.findByText('US$100.00');
    const loading = () =>
      screen.queryByRole('status', { name: 'Loading exchange rate' });
    const warning = () => screen.queryByText(/Exchange rate unavailable/);
    expect(loading()).toBeTruthy();
    expect(warning()).toBeNull();
    expect(screen.queryByText('All time')).toBeNull();
    expect(screen.queryByText('By year')).toBeNull();
    settle();
    await waitFor(() => expect(warning()).toBeTruthy());
    expect(loading()).toBeNull();
    expect(screen.queryByText('All time')).toBeNull();
    expect(screen.queryByText('By year')).toBeNull();
  }
);

it('keeps By stock waiting, not failing, while the exchange rate loads', async () => {
  api.fetchExchangeRate.mockReturnValue(new Promise(() => {}));
  api.getDividends.mockResolvedValue([
    paid('usd', new Date().toISOString().slice(0, 10), { currency: 'USD' }),
  ]);
  mount();
  await screen.findByRole('heading', { name: 'By stock' });
  expect(screen.queryByText('Calculation unavailable')).toBeNull();
  expect(screen.getAllByText('Loading exchange rate')).toHaveLength(2);
});

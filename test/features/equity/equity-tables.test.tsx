// @vitest-environment jsdom
import { DistributionsSection } from '@/features/equity/components/distributions-section';
import { DividendScanDialog } from '@/features/equity/components/dividend-scan-dialog';
import { DividendTable } from '@/features/equity/components/dividend-table';
import { HoldingsTable } from '@/features/equity/components/holdings-table';
import { TradeTable } from '@/features/equity/components/trade-table';
import { YieldOnCostTable } from '@/features/equity/components/yield-on-cost-table';
import type { DividendData, EquityTradeData } from '@/features/equity/types';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

const data = vi.hoisted(() => ({ dividends: [] as unknown[] }));
vi.mock('@/features/equity/actions/price-actions', () => ({
  fetchDividends: vi
    .fn()
    .mockResolvedValue({ points: [{ exDate: '2026-03-05', dpu: 0.5 }] }),
}));
vi.mock('@/features/equity/hooks/use-equity', () => ({
  useDeleteTrade: () => ({ isPending: false, mutateAsync: vi.fn() }),
}));
vi.mock('@/features/equity/hooks/use-dividends', () => ({
  useDividends: () => ({
    data: data.dividends,
    isPending: false,
    isError: false,
    isSuccess: true,
    refetch: vi.fn(),
  }),
  useDeleteDividend: () => ({ isPending: false, mutateAsync: vi.fn() }),
  useCreateDividend: () => ({ isPending: false, mutateAsync: vi.fn() }),
  useUpdateDividend: () => ({ isPending: false, mutateAsync: vi.fn() }),
  useCreateDividends: () => ({ isPending: false, mutateAsync: vi.fn() }),
}));
vi.mock('@/features/equity/hooks/use-prices', () => ({
  useStockPrices: () => ({
    data: { DBS: { price: 1234.5, currency: 'SGD' } },
    isLoading: false,
    isError: false,
  }),
  useExchangeRate: () => ({ data: 1.3, isError: false }),
}));
vi.mock('@/features/equity/components/dividend-income-chart', () => ({
  DividendIncomeChart: () => null,
}));

afterEach(() => {
  cleanup();
  data.dividends = [];
});

const trade: EquityTradeData = {
  id: 't1',
  date: '2026-01-01',
  broker: 'DBS Vickers',
  ticker: 'DBS',
  action: 'buy',
  shares: 100,
  price: 1000,
  fees: 1.5,
  isCdp: true,
  isPO: false,
};
const dividend: DividendData = {
  id: 'd1',
  date: '2026-02-01',
  ticker: 'DBS',
  amount: 1234.5,
  currency: 'SGD',
};

function expectColumns(table: HTMLElement, numeric: string[]) {
  const headers = within(table).getAllByRole('columnheader');
  const cells = table.querySelectorAll('tbody tr:first-child td');
  headers.forEach((header, index) => {
    const right = numeric.includes(header.textContent!);
    if (header.textContent === 'Actions') return;
    for (const element of [header, cells[index]]) {
      expect(
        element.classList.contains('text-right'),
        header.textContent!
      ).toBe(right);
      expect(element.classList.contains('text-center')).toBe(false);
    }
    expect(cells[index].classList.contains('tabular-nums')).toBe(right);
    // Emphasis belongs to cell content, never to the shared header.
    expect(header.className).not.toMatch(/font-(mono|semibold|bold)/);
  });
}

describe('equity tables', () => {
  it('frames trades with a heading and note, numbers right and in cents', () => {
    render(<TradeTable trades={[trade]} />);
    expect(screen.getByRole('heading', { name: 'Trades' })).toBeTruthy();
    expect(screen.getByText(/No FX conversion/)).toBeTruthy();
    expectColumns(screen.getByRole('table'), [
      'Shares',
      'Price',
      'Fees',
      'Gross value',
    ]);
    expect(screen.getByText('$1,000.00')).toBeTruthy();
    expect(screen.getByText('$1.50')).toBeTruthy();
    expect(screen.getByText('$100,000.00')).toBeTruthy();
    expect(screen.getByText('Actions').className).toBe('sr-only');
  });

  it('frames distributions with right-aligned cents', () => {
    render(<DividendTable dividends={[dividend]} />);
    const table = screen.getByRole('table');
    expectColumns(table, ['Amount']);
    expect(screen.getByText('$1,234.50')).toBeTruthy();
    expect(table.closest('[data-slot="table-frame-box"]')).toBeTruthy();
  });

  it('puts holdings in a flush frame that may shrink, numbers right', () => {
    render(<HoldingsTable trades={[trade]} />);
    fireEvent.click(screen.getByRole('button', { name: /SG Stocks/ }));
    const table = screen.getByRole('table');
    expectColumns(table, ['Price', 'Shares', 'Avg Cost', 'Win/Lose']);
    expect(within(table).getByText('$1,234.50')).toBeTruthy();
    const box = table.closest('[data-slot="table-frame-box"]')!;
    expect(box.classList.contains('border')).toBe(false);
    expect(
      table.closest('[data-slot="accordion"]')!.parentElement!.className
    ).toContain('min-w-0');
  });

  it('sorts yield from the keyboard and reports it', async () => {
    const user = userEvent.setup();
    render(
      <YieldOnCostTable
        trades={[trade, { ...trade, id: 't2', ticker: 'OCBC' }]}
        dividends={[
          dividend,
          { ...dividend, id: 'd2', ticker: 'OCBC', amount: 2000 },
        ]}
        usdSgdRate={1.3}
        asOf="2026-03-01"
      />
    );
    expect(screen.getByRole('heading', { name: 'By stock' })).toBeTruthy();
    const header = screen.getByRole('columnheader', { name: 'Last 12 months' });
    expect(header.className).toContain('text-right');
    const first = () => screen.getAllByRole('row')[1].textContent;
    within(header).getByRole('button').focus();
    await user.keyboard('{Enter}');
    expect(header.getAttribute('aria-sort')).toBe('descending');
    expect(first()).toContain('OCBC');
    expect(first()).toContain('$2,000.00');
    await user.keyboard(' ');
    expect(header.getAttribute('aria-sort')).toBe('ascending');
    expect(first()).toContain('DBS');
  });

  it.each([
    ['trade', 'Delete trade'],
    ['distribution', 'Delete dividend'],
  ])('returns focus to the %s bin after cancelling', async (kind, name) => {
    const user = userEvent.setup();
    render(
      kind === 'trade' ? (
        <TradeTable trades={[trade]} />
      ) : (
        <DividendTable dividends={[dividend]} />
      )
    );
    const bin = screen.getByRole('button', { name });
    bin.focus();
    await user.keyboard('{Enter}');
    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: 'Cancel',
      })
    );
    await waitFor(() => expect(document.activeElement).toBe(bin));
  });

  it('returns focus to the control that opened the form or scan', async () => {
    const user = userEvent.setup();
    data.dividends = [dividend];
    render(<DistributionsSection trades={[trade]} />);
    for (const name of ['Edit dividend', 'Add']) {
      const opener = screen.getByRole('button', { name });
      opener.focus();
      await user.keyboard('{Enter}');
      await user.click(screen.getByRole('button', { name: 'Close' }));
      await waitFor(() => expect(document.activeElement).toBe(opener));
    }
    const scan = screen.getByRole('button', { name: 'Scan' });
    scan.focus();
    await user.keyboard('{Enter}');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(document.activeElement).toBe(scan));
  });

  it('frames scan results with a written ex-date', async () => {
    render(
      <DividendScanDialog
        open
        onOpenChange={vi.fn()}
        trades={[trade]}
        existing={[]}
      />
    );
    expect(await screen.findByText('05 Mar 2026')).toBeTruthy();
    const table = screen.getByRole('table');
    expect(table.closest('[data-slot="table-frame-box"]')).toBeTruthy();
    for (const name of ['Shares', 'Amount'])
      expect(screen.getByRole('columnheader', { name }).className).toContain(
        'text-right'
      );
  });
});

describe('by stock', () => {
  const usTrade: EquityTradeData = { ...trade, ticker: 'AAPL', market: 'US' };
  const usDividend: DividendData = {
    ...dividend,
    ticker: 'AAPL',
    currency: 'USD',
    date: '2026-02-01',
  };
  const table = (rateLoading: boolean) => (
    <YieldOnCostTable
      trades={[usTrade]}
      dividends={[usDividend]}
      usdSgdRate={null}
      rateLoading={rateLoading}
      asOf="2026-03-01"
    />
  );

  it('holds a placeholder while the exchange rate loads', () => {
    render(table(true));
    const cells = within(screen.getAllByRole('row')[1]).getAllByRole('cell');
    for (const cell of cells.slice(1))
      expect(cell.textContent).toBe('Loading exchange rate');
    expect(screen.queryByText('Calculation unavailable')).toBeNull();
  });

  it('says the figure is unavailable once the rate has failed', () => {
    render(table(false));
    expect(screen.getByText('Calculation unavailable')).toBeTruthy();
    expect(screen.queryByText('Loading exchange rate')).toBeNull();
  });

  it('counts a payment made on 1 March when viewed on 29 February', () => {
    render(
      <YieldOnCostTable
        trades={[trade]}
        dividends={[{ ...dividend, date: '2027-03-01', amount: 20 }]}
        usdSgdRate={1.3}
        asOf="2028-02-29"
      />
    );
    expect(screen.getByText('$20.00')).toBeTruthy();
  });
});

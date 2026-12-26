// @vitest-environment jsdom
import WealthPage from '@/app/dashboard/wealth/page';
import '@testing-library/jest-dom/vitest';
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const nav = vi.hoisted(() => ({ query: '' }));

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(nav.query),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
const ready = { isLoading: false, isError: false, refetch: vi.fn() };
vi.mock('@/features/assets', () => ({
  useSnapshots: () => ({ ...ready, data: [] }),
  useChartData: () => [],
  calculateTotal: () => 0,
  SummaryCards: () => <p>summary-cards</p>,
  AssetLineChart: () => <p>line-chart</p>,
  CategoryBreakdown: () => <p>category-breakdown</p>,
  SnapshotTable: () => <p>snapshot-table</p>,
  SnapshotForm: ({ editId }: { editId?: string }) => (
    <p>snapshot-form {editId ?? 'new'}</p>
  ),
}));
vi.mock('@/features/equity', () => ({
  useTrades: () => ({ ...ready, data: [] }),
  PortfolioSummary: () => <p>portfolio-summary</p>,
  HoldingsTable: () => <p>holdings-table</p>,
  TradeTable: () => <p>trade-table</p>,
  DistributionsSection: () => <p>distributions</p>,
  TradeFormDialog: ({ open }: { open: boolean }) =>
    open ? <p>trade-dialog</p> : null,
}));
vi.mock('@/features/investment-api', () => ({
  JournalTab: () => <p>journal-tab</p>,
}));

afterEach(cleanup);

const pressed = (name: string) =>
  screen.getByRole('button', { name }).getAttribute('aria-pressed');

describe('wealth page', () => {
  it('opens Overview by default without a Monthly plan section', () => {
    nav.query = '';
    render(<WealthPage />);
    expect(pressed('Overview')).toBe('true');
    expect(screen.getByText('line-chart')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Monthly plan' })).toBeNull();
  });

  it.each([
    [
      'holdings',
      'Investments',
      ['portfolio-summary', 'holdings-table', 'trade-table'],
    ],
    ['trades', 'Investments', ['trade-table']],
    ['dividends', 'Dividends', ['distributions']],
    ['history', 'Balances', ['snapshot-table']],
    ['journal', 'Decisions', ['journal-tab']],
  ])('renders the %s tab', (view, label, texts) => {
    nav.query = `view=${view}`;
    render(<WealthPage />);
    expect(pressed(label)).toBe('true');
    for (const text of texts) expect(screen.getByText(text)).toBeVisible();
  });

  it('opens Investments without an introduction line', () => {
    nav.query = 'view=holdings';
    render(<WealthPage />);
    expect(screen.queryByText(/The stocks you own/)).toBeNull();
  });

  it('orders whole-wealth views before stock views', () => {
    nav.query = '';
    render(<WealthPage />);
    const tabs = screen.getByRole('group', { name: 'Wealth views' });
    expect(
      within(tabs)
        .getAllByRole('button')
        .map((button) => button.textContent)
    ).toEqual([
      'Overview',
      'Balances',
      'Investments',
      'Dividends',
      'Decisions',
    ]);
  });

  it('falls back to Overview for an unknown view', () => {
    nav.query = 'view=bogus';
    render(<WealthPage />);
    expect(pressed('Overview')).toBe('true');
  });

  it('opens the snapshot dialog for ?add=snapshot', () => {
    nav.query = 'add=snapshot&edit=2026-03';
    render(<WealthPage />);
    expect(screen.getByText('snapshot-form 2026-03')).toBeVisible();
  });

  it('opens the trade dialog for ?add=trade', () => {
    nav.query = 'add=trade';
    render(<WealthPage />);
    expect(screen.getByText('trade-dialog')).toBeVisible();
  });

  it('keeps dialogs closed without ?add=', () => {
    nav.query = '';
    render(<WealthPage />);
    expect(screen.queryByText(/snapshot-form/)).toBeNull();
    expect(screen.queryByText('trade-dialog')).toBeNull();
  });

  it('returns focus to what opened the snapshot dialog', async () => {
    nav.query = 'view=history';
    const { rerender } = render(<WealthPage />);
    const opener = screen.getByRole('button', { name: 'Balances' });
    opener.focus();
    nav.query = 'view=history&add=snapshot';
    rerender(<WealthPage />);
    expect(screen.getByText('snapshot-form new')).toBeVisible();
    nav.query = 'view=history';
    rerender(<WealthPage />);
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });
});

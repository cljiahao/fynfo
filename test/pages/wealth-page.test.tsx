// @vitest-environment jsdom
import WealthPage from '@/app/dashboard/wealth/page';
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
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
vi.mock('@/app/dashboard/wealth/monthly-plan', () => ({
  MonthlyPlan: () => <p>monthly-plan-body</p>,
}));

afterEach(cleanup);

const pressed = (name: string) =>
  screen.getByRole('button', { name }).getAttribute('aria-pressed');

describe('wealth page', () => {
  it('opens Overview by default with the Monthly plan collapsed', () => {
    nav.query = '';
    render(<WealthPage />);
    expect(pressed('Overview')).toBe('true');
    expect(screen.getByText('line-chart')).toBeVisible();
    expect(
      screen.getByRole('button', { name: 'Monthly plan' })
    ).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('monthly-plan-body')).toBeNull();
  });

  it.each([
    [
      'holdings',
      'Holdings & trades',
      ['portfolio-summary', 'holdings-table', 'trade-table'],
    ],
    ['dividends', 'Dividends', ['distributions']],
    ['history', 'History', ['snapshot-table']],
    ['journal', 'Journal', ['journal-tab']],
  ])('renders the %s tab', (view, label, texts) => {
    nav.query = `view=${view}`;
    render(<WealthPage />);
    expect(pressed(label)).toBe('true');
    for (const text of texts) expect(screen.getByText(text)).toBeVisible();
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
});

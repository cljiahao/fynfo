// @vitest-environment jsdom
import SpendingPage from '@/app/dashboard/spending/page';
import '@testing-library/jest-dom/vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

const nav = vi.hoisted(() => ({
  query: '',
  push: vi.fn(),
  replace: vi.fn(),
}));
const load = vi.hoisted(() => ({ isError: false }));

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(nav.query),
  useRouter: () => ({ push: nav.push, replace: nav.replace }),
}));
vi.mock('@/features/expenses', () => ({
  useExpenses: () => ({
    data: [],
    isLoading: false,
    isError: load.isError,
    refetch: vi.fn(),
  }),
  buildPersonGroups: () => [{}],
  ExpenseChart: () => <p>expense-chart</p>,
  OwedSummary: () => <p>owed-summary</p>,
  CaptureQueueBanner: () => null,
  ApplePaySetup: () => <p>apple-pay-setup</p>,
  ExpenseEntry: ({
    add,
    renderViews,
    onAddChange,
  }: {
    add: string | null;
    renderViews: (transactions: React.ReactNode) => React.ReactNode;
    onAddChange: (next: null) => void;
  }) => (
    <div>
      <p>add-mode {add ?? 'none'}</p>
      <button onClick={() => onAddChange(null)}>close-add</button>
      {renderViews(<p>transactions-list</p>)}
    </div>
  ),
}));
vi.mock('@/features/merchant-rules', () => ({
  MerchantRulesPanel: () => <p>merchant-rules</p>,
}));
vi.mock('@/features/capture-keys', () => ({
  CaptureKeysManager: () => <p>capture-keys</p>,
}));
vi.mock('@/features/review', () => ({ ReviewMonthSheet: () => null }));

afterEach(() => {
  cleanup();
  load.isError = false;
  nav.push.mockClear();
  nav.replace.mockClear();
});

describe('spending page', () => {
  it('composes chart and owed summary in Overview with Transactions and Rules tabs', () => {
    nav.query = '';
    render(<SpendingPage />);
    expect(screen.getByRole('heading', { name: 'Spending' })).toBeVisible();
    expect(screen.getByText('expense-chart')).toBeVisible();
    expect(screen.getByText('owed-summary')).toBeVisible();
    expect(screen.queryByText('transactions-list')).toBeNull();
    expect(screen.getByText('add-mode none')).toBeVisible();
    expect(
      screen.getAllByRole('button', { pressed: true }).map((b) => b.textContent)
    ).toEqual(['Overview']);
  });

  it.each([
    ['add=manual', 'manual'],
    ['add=import', 'import'],
    ['add=bogus', 'none'],
  ])('maps ?%s to the %s panel', (query, mode) => {
    nav.query = query;
    render(<SpendingPage />);
    expect(screen.getByText(`add-mode ${mode}`)).toBeVisible();
  });

  it('offers only the two add modes in the Add expense menu', async () => {
    nav.query = '';
    render(<SpendingPage />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Add expense/ }));
    expect(
      screen.getAllByRole('menuitem').map((item) => item.textContent)
    ).toEqual(['Manual', 'Import statement']);
    await user.click(screen.getByRole('menuitem', { name: 'Manual' }));
    expect(nav.push).toHaveBeenCalledWith('/dashboard/spending?add=manual');
    await user.click(screen.getByRole('button', { name: /Add expense/ }));
    await user.click(
      screen.getByRole('menuitem', { name: 'Import statement' })
    );
    expect(nav.push).toHaveBeenLastCalledWith('/dashboard/spending?add=import');
  });

  it('opens the Apple Pay sheet from ?setup=apple-pay', () => {
    nav.query = 'setup=apple-pay';
    render(<SpendingPage />);
    const sheet = screen.getByRole('dialog', { name: 'Apple Pay setup' });
    expect(sheet).toHaveTextContent('capture-keys');
    expect(sheet).toHaveTextContent('apple-pay-setup');
  });

  it('keeps the sheet mounted when expenses fail to load', () => {
    nav.query = 'setup=apple-pay';
    const { rerender } = render(<SpendingPage />);
    const sheet = screen.getByRole('dialog', { name: 'Apple Pay setup' });
    load.isError = true;
    rerender(<SpendingPage />);
    expect(screen.queryByText('expense-chart')).toBeNull();
    expect(sheet).toBeInTheDocument();
  });

  it('returns focus to Add expense when the sheet closes', async () => {
    nav.query = 'setup=apple-pay';
    const { rerender } = render(<SpendingPage />);
    nav.query = '';
    rerender(<SpendingPage />);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Add expense/ })).toHaveFocus()
    );
  });

  it('returns focus to the Transactions setup button when the sheet closes', async () => {
    nav.query = 'view=transactions&setup=apple-pay';
    const { rerender } = render(<SpendingPage />);
    nav.query = 'view=transactions';
    rerender(<SpendingPage />);
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Apple Pay setup' })
      ).toHaveFocus()
    );
  });

  it('does not push another history entry for the mode already open', async () => {
    nav.query = 'add=manual';
    render(<SpendingPage />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Add expense/ }));
    await user.click(screen.getByRole('menuitem', { name: 'Manual' }));
    expect(nav.push).not.toHaveBeenCalled();
  });

  it('replaces the URL when the panel closes', async () => {
    nav.query = 'add=manual';
    render(<SpendingPage />);
    fireEvent.click(screen.getByText('close-add'));
    await waitFor(() =>
      expect(nav.replace).toHaveBeenCalledWith('/dashboard/spending', {
        scroll: false,
      })
    );
  });
});

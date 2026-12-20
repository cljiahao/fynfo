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

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(nav.query),
  useRouter: () => ({ push: nav.push, replace: nav.replace }),
}));
vi.mock('@/features/expenses', () => ({
  useExpenses: () => ({
    data: [],
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
  ExpenseChart: () => <p>expense-chart</p>,
  OwedSummary: () => <p>owed-summary</p>,
  ExpenseEntry: ({
    add,
    overview,
    onAddChange,
  }: {
    add: string | null;
    overview: React.ReactNode;
    onAddChange: (next: null) => void;
  }) => (
    <div>
      {overview}
      <p>add-mode {add ?? 'none'}</p>
      <button onClick={() => onAddChange(null)}>close-add</button>
      <p>transactions-list</p>
    </div>
  ),
}));

afterEach(() => {
  cleanup();
  nav.push.mockClear();
  nav.replace.mockClear();
});

describe('spending page', () => {
  it('composes chart, owed summary and transactions without tabs', () => {
    nav.query = '';
    render(<SpendingPage />);
    expect(screen.getByRole('heading', { name: 'Spending' })).toBeVisible();
    expect(screen.getByText('expense-chart')).toBeVisible();
    expect(screen.getByText('owed-summary')).toBeVisible();
    expect(screen.getByText('transactions-list')).toBeVisible();
    expect(screen.getByText('add-mode none')).toBeVisible();
    expect(screen.queryByRole('tab')).toBeNull();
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

  it('offers Manual, Import statement and Apple Pay in one Add expense menu', async () => {
    nav.query = '';
    render(<SpendingPage />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Add expense/ }));
    expect(screen.getByRole('menuitem', { name: 'Apple Pay' })).toHaveAttribute(
      'href',
      '/dashboard/expenses/capture'
    );
    await user.click(screen.getByRole('menuitem', { name: 'Manual' }));
    expect(nav.push).toHaveBeenCalledWith('/dashboard/spending?add=manual');
    await user.click(screen.getByRole('button', { name: /Add expense/ }));
    await user.click(
      screen.getByRole('menuitem', { name: 'Import statement' })
    );
    expect(nav.push).toHaveBeenLastCalledWith('/dashboard/spending?add=import');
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

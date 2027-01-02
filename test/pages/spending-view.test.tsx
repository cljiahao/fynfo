// @vitest-environment jsdom
import { SpendingView } from '@/app/dashboard/spending/spending-view';
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const nav = vi.hoisted(() => ({
  params: new URLSearchParams(),
  replace: vi.fn(),
  push: vi.fn(),
}));
const owed = vi.hoisted(() => ({ groups: [] as unknown[] }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: nav.replace, push: nav.push }),
  useSearchParams: () => nav.params,
}));
vi.mock('@/features/expenses', () => ({
  useExpenses: () => ({
    data: [],
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
  buildPersonGroups: () => owed.groups,
  ExpenseChart: () => <p>chart</p>,
  OwedSummary: () => null,
  CaptureQueueBanner: () => <p>banner</p>,
  ExpenseEntry: ({
    renderViews,
    onAddChange,
    target,
    onTargetDone,
    onShowExpense,
  }: {
    renderViews: (transactions: ReactNode) => ReactNode;
    onAddChange: (next: null) => void;
    target: string | null;
    onTargetDone: () => void;
    onShowExpense: (id: string) => void;
  }) => (
    <>
      <p>target:{target ?? 'none'}</p>
      <button onClick={onTargetDone}>target-done</button>
      <button onClick={() => onShowExpense('exp_2')}>show-expense</button>
      <button onClick={() => onAddChange(null)}>close-add</button>
      {renderViews(<p>table</p>)}
    </>
  ),
}));
vi.mock('@/features/merchant-rules', () => ({
  MerchantRulesPanel: ({ expenses }: { expenses: unknown[] }) => (
    <p>rules panel: {expenses.length}</p>
  ),
}));
vi.mock('@/features/review', () => ({
  ReviewMonthSheet: ({ open }: { open: boolean }) =>
    open ? <p>review sheet</p> : null,
}));

afterEach(() => {
  cleanup();
  nav.params = new URLSearchParams();
  nav.replace.mockClear();
  nav.push.mockClear();
  owed.groups = [];
});

describe('SpendingView', () => {
  it('passes ?expense to the table and drops it once reached', async () => {
    nav.params = new URLSearchParams('view=transactions&expense=exp_1');
    render(<SpendingView />);
    expect(screen.getByText('target:exp_1')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'target-done' }));
    expect(nav.replace).toHaveBeenCalledWith(
      '/dashboard/spending?view=transactions',
      { scroll: false }
    );
    await userEvent.click(screen.getByRole('button', { name: 'show-expense' }));
    expect(nav.replace).toHaveBeenLastCalledWith(
      '/dashboard/spending?view=transactions&expense=exp_2',
      { scroll: false }
    );
  });

  it('opens Transactions for an expense link that names no view', () => {
    nav.params = new URLSearchParams('expense=exp_1');
    render(<SpendingView />);
    expect(
      screen.getByRole('button', { name: 'Transactions', pressed: true })
    ).toBeInTheDocument();
    expect(screen.getByText('table')).toBeVisible();
  });

  it('ignores a malformed expense id', () => {
    nav.params = new URLSearchParams('view=transactions&expense=%3Cx%3E');
    render(<SpendingView />);
    expect(screen.getByText('target:none')).toBeInTheDocument();
  });

  it('defaults to Overview and offers the Review month button', async () => {
    render(<SpendingView />);
    expect(
      screen.getByRole('button', { name: 'Overview', pressed: true })
    ).toBeInTheDocument();
    expect(screen.getByText('chart')).toBeVisible();
    expect(screen.queryByText('review sheet')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Review month' }));
    expect(nav.replace).toHaveBeenCalledWith('/dashboard/spending?review=1', {
      scroll: false,
    });
  });

  it('opens the sheet when ?review=1 arrives while already mounted', () => {
    const { rerender } = render(<SpendingView />);
    expect(screen.queryByText('review sheet')).toBeNull();
    nav.params = new URLSearchParams('review=1');
    rerender(<SpendingView />);
    expect(screen.getByText('review sheet')).toBeInTheDocument();
  });

  it('opens the review sheet from ?review=1', () => {
    nav.params = new URLSearchParams('review=1');
    render(<SpendingView />);
    expect(screen.getByText('review sheet')).toBeInTheDocument();
  });

  it('selects the Rules tab from ?view=rules and shows only merchant rules', () => {
    nav.params = new URLSearchParams('view=rules');
    render(<SpendingView />);
    expect(
      screen.getByRole('button', { name: 'Rules', pressed: true })
    ).toBeInTheDocument();
    expect(screen.getByText('rules panel: 0')).toBeVisible();
  });

  it('puts Review month on the tab row, on Overview only', async () => {
    const { rerender } = render(<SpendingView />);
    const button = screen.getByRole('button', { name: 'Review month' });
    const tabs = screen.getByRole('group', { name: 'Spending views' });
    expect(tabs).not.toContainElement(button);
    expect(tabs.parentElement).toContainElement(button);
    for (const view of ['transactions', 'rules']) {
      nav.params = new URLSearchParams(`view=${view}`);
      rerender(<SpendingView />);
      expect(screen.queryByRole('button', { name: 'Review month' })).toBeNull();
    }
  });

  it('puts Apple Pay setup on the tab row, on Transactions only', () => {
    nav.params = new URLSearchParams('view=transactions');
    const { rerender } = render(<SpendingView />);
    const button = screen.getByRole('button', { name: 'Apple Pay setup' });
    const tabs = screen.getByRole('group', { name: 'Spending views' });
    expect(tabs).not.toContainElement(button);
    expect(tabs.parentElement).toContainElement(button);
    for (const view of ['overview', 'rules']) {
      nav.params = new URLSearchParams(`view=${view}`);
      rerender(<SpendingView />);
      expect(
        screen.queryByRole('button', { name: 'Apple Pay setup' })
      ).toBeNull();
    }
  });

  it('gives the chart two thirds only when someone owes', () => {
    const { rerender } = render(<SpendingView />);
    const wrapper = () => screen.getByText('chart').parentElement!;
    expect(wrapper()).not.toHaveClass('lg:col-span-2');
    expect(wrapper().parentElement).not.toHaveClass('lg:grid-cols-3');
    owed.groups = [{}];
    rerender(<SpendingView />);
    expect(wrapper()).toHaveClass('lg:col-span-2');
    expect(wrapper().parentElement).toHaveClass('lg:grid-cols-3');
  });

  it('keeps setup when switching tabs', async () => {
    nav.params = new URLSearchParams('setup=apple-pay');
    render(<SpendingView />);
    await userEvent.click(screen.getByRole('button', { name: 'Transactions' }));
    expect(nav.replace).toHaveBeenCalledWith(
      '/dashboard/spending?view=transactions&setup=apple-pay',
      { scroll: false }
    );
  });

  it('keeps setup when the add panel opens or closes', async () => {
    nav.params = new URLSearchParams('setup=apple-pay');
    const { rerender } = render(<SpendingView />);
    await userEvent.click(screen.getByRole('button', { name: /Add expense/ }));
    await userEvent.click(
      await screen.findByRole('menuitem', { name: 'Manual' })
    );
    expect(nav.push).toHaveBeenCalledWith(
      '/dashboard/spending?add=manual&setup=apple-pay'
    );
    nav.params = new URLSearchParams('add=manual&setup=apple-pay');
    rerender(<SpendingView />);
    await userEvent.click(screen.getByRole('button', { name: 'close-add' }));
    expect(nav.replace).toHaveBeenCalledWith(
      '/dashboard/spending?setup=apple-pay',
      { scroll: false }
    );
  });

  it('keeps setup when the monthly review opens', async () => {
    nav.params = new URLSearchParams('setup=apple-pay');
    render(<SpendingView />);
    await userEvent.click(screen.getByRole('button', { name: 'Review month' }));
    expect(nav.replace).toHaveBeenCalledWith(
      '/dashboard/spending?review=1&setup=apple-pay',
      { scroll: false }
    );
  });

  it('falls back to Overview for an unknown view', () => {
    nav.params = new URLSearchParams('view=bogus');
    render(<SpendingView />);
    expect(
      screen.getByRole('button', { name: 'Overview', pressed: true })
    ).toBeInTheDocument();
  });

  it('writes ?view= when switching tabs and keeps add', async () => {
    nav.params = new URLSearchParams('add=manual');
    render(<SpendingView />);
    await userEvent.click(screen.getByRole('button', { name: 'Transactions' }));
    expect(nav.replace).toHaveBeenCalledWith(
      '/dashboard/spending?view=transactions&add=manual',
      { scroll: false }
    );
  });

  it('opens Apple Pay setup from the Transactions button without dropping the panel', async () => {
    nav.params = new URLSearchParams('view=transactions&add=manual');
    render(<SpendingView />);
    await userEvent.click(
      screen.getByRole('button', { name: 'Apple Pay setup' })
    );
    expect(nav.push).toHaveBeenCalledWith(
      '/dashboard/spending?view=transactions&add=manual&setup=apple-pay'
    );
  });
});

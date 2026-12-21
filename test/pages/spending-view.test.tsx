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
  buildPersonGroups: () => [],
  ExpenseChart: () => <p>chart</p>,
  OwedSummary: () => null,
  CaptureQueueBanner: () => <p>banner</p>,
  ApplePaySetup: () => <a href="/dashboard/expenses/capture">apple pay</a>,
  ExpenseEntry: ({
    renderViews,
  }: {
    renderViews: (transactions: ReactNode) => ReactNode;
  }) => <>{renderViews(<p>table</p>)}</>,
}));
vi.mock('@/features/merchant-rules', () => ({
  MerchantRulesPanel: () => <p>rules panel</p>,
}));
vi.mock('@/features/review', () => ({
  ReviewMonthSheet: ({ open }: { open: boolean }) =>
    open ? <p>review sheet</p> : null,
}));

afterEach(() => {
  cleanup();
  nav.params = new URLSearchParams();
  nav.replace.mockClear();
});

describe('SpendingView', () => {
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

  it('selects the Rules tab from ?view=rules and shows merchant rules and Apple Pay', () => {
    nav.params = new URLSearchParams('view=rules');
    render(<SpendingView />);
    expect(
      screen.getByRole('button', { name: 'Rules', pressed: true })
    ).toBeInTheDocument();
    expect(screen.getByText('rules panel')).toBeVisible();
    expect(screen.getByRole('link', { name: 'apple pay' })).toHaveAttribute(
      'href',
      '/dashboard/expenses/capture'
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

  it('lists only Manual and Import statement in the Add menu', async () => {
    render(<SpendingView />);
    await userEvent.click(screen.getByRole('button', { name: /Add expense/ }));
    const items = await screen.findAllByRole('menuitem');
    expect(items.map((item) => item.textContent)).toEqual([
      'Manual',
      'Import statement',
    ]);
  });
});

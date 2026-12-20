// @vitest-environment jsdom
import ExpensesPage from '@/app/dashboard/expenses/page';
import IncomePage from '@/app/dashboard/income/page';
import WealthPage from '@/app/dashboard/wealth/page';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

const query = vi.hoisted(() => ({
  data: undefined,
  isLoading: false,
  isError: true,
  refetch: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/features/assets', () => ({
  useSnapshots: () => query,
  useChartData: () => [],
  calculateTotal: () => 0,
}));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock('@/features/equity', () => ({ useTrades: () => query }));
vi.mock('@/features/salary', () => ({ useSalaryRecords: () => query }));
vi.mock('@/features/profile', () => ({ useProfile: () => query }));
vi.mock('@/features/expenses', () => ({ useExpenses: () => query }));
afterEach(() => {
  cleanup();
  query.refetch.mockClear();
});

it.each([
  ['wealth', WealthPage],
  ['income', IncomePage],
  ['expenses', ExpensesPage],
] as const)(
  '%s shows an opaque retry state instead of empty financial content',
  (_, Page) => {
    render(<Page />);
    expect(screen.getByRole('alert')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(query.refetch).toHaveBeenCalled();
    expect(screen.queryByRole('link', { name: 'Add Snapshot' })).toBeNull();
    expect(
      screen.queryByRole('button', { name: /Add Trade|Add Record/ })
    ).toBeNull();
  }
);

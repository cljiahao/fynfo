import ExpenseCapturePage from '@/app/dashboard/expenses/capture/page';
import ExpensesRedirect from '@/app/dashboard/expenses/page';
import { spendingHref } from '@/app/dashboard/spending/spending-views';
import { PAGE_ROUTES } from '@/lib/constants/routes';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const redirect = vi.hoisted(() =>
  vi.fn((url: string) => {
    throw new Error(`REDIRECT:${url}`);
  })
);
vi.mock('next/navigation', () => ({ redirect }));
vi.mock('@/features/expenses', () => ({ CaptureConfirm: () => null }));

async function target(params: Record<string, string | string[]> = {}) {
  await expect(
    ExpensesRedirect({ searchParams: Promise.resolve(params) })
  ).rejects.toThrow('REDIRECT:');
  return redirect.mock.calls.at(-1)?.[0];
}

beforeEach(() => {
  redirect.mockClear();
});

describe('expenses redirect', () => {
  it.each([
    [{}, '/dashboard/spending'],
    [{ add: 'manual' }, '/dashboard/spending?add=manual'],
    [{ add: '1' }, '/dashboard/spending?add=manual'],
    [{ add: 'import' }, '/dashboard/spending?add=import'],
    [{ add: ['import', 'manual'] }, '/dashboard/spending?add=import'],
    [{ tab: 'import' }, '/dashboard/spending?add=import'],
    [{ view: 'transactions' }, '/dashboard/spending'],
    [{ tab: 'spending' }, '/dashboard/spending'],
  ])('%j -> %s', async (params, expected) => {
    expect(await target(params)).toBe(expected);
  });
});

describe('spending href', () => {
  it('adds the query only when a panel is requested', () => {
    expect(spendingHref()).toBe(PAGE_ROUTES.SPENDING);
    expect(spendingHref({ add: null })).toBe(PAGE_ROUTES.SPENDING);
    expect(spendingHref({ add: 'import' })).toBe(
      `${PAGE_ROUTES.SPENDING}?add=import`
    );
  });
});

describe('expense capture route', () => {
  it('keeps the Apple Pay Shortcut URL and still renders its own page', () => {
    expect(PAGE_ROUTES.EXPENSE_CAPTURE).toBe('/dashboard/expenses/capture');
    expect(typeof ExpenseCapturePage).toBe('function');
    expect(ExpenseCapturePage()).toBeTruthy();
    expect(redirect).not.toHaveBeenCalled();
  });
});

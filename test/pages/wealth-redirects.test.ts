import AssetsRedirect from '@/app/dashboard/assets/page';
import EntryRedirect from '@/app/dashboard/entry/page';
import EquityRedirect from '@/app/dashboard/equity/page';
import SalaryRedirect from '@/app/dashboard/salary/page';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const redirect = vi.hoisted(() =>
  vi.fn((url: string) => {
    throw new Error(`REDIRECT:${url}`);
  })
);
vi.mock('next/navigation', () => ({ redirect }));

async function target(
  page: (props: {
    searchParams: Promise<Record<string, string | string[]>>;
  }) => Promise<unknown>,
  params: Record<string, string | string[]> = {}
) {
  await expect(page({ searchParams: Promise.resolve(params) })).rejects.toThrow(
    'REDIRECT:'
  );
  return redirect.mock.calls.at(-1)?.[0];
}

beforeEach(() => {
  redirect.mockClear();
});

describe('assets redirect', () => {
  it.each([
    [{}, '/dashboard/wealth'],
    [{ view: 'history' }, '/dashboard/wealth?view=history'],
    [{ view: 'overview' }, '/dashboard/wealth'],
    [{ view: 'nonsense' }, '/dashboard/wealth'],
  ])('%j -> %s', async (params, expected) => {
    expect(await target(AssetsRedirect, params)).toBe(expected);
  });
});

describe('equity redirect', () => {
  it.each([
    [{}, '/dashboard/wealth?view=holdings'],
    [{ view: 'trades' }, '/dashboard/wealth?view=holdings'],
    [{ view: 'holdings' }, '/dashboard/wealth?view=holdings'],
    [{ view: 'dividends' }, '/dashboard/wealth?view=dividends'],
    [{ tab: 'dividends' }, '/dashboard/wealth?view=dividends'],
    [{ view: 'nonsense' }, '/dashboard/wealth?view=holdings'],
  ])('%j -> %s', async (params, expected) => {
    expect(await target(EquityRedirect, params)).toBe(expected);
  });
});

describe('entry redirect', () => {
  it('opens the snapshot dialog', async () => {
    expect(await target(EntryRedirect)).toBe('/dashboard/wealth?add=snapshot');
  });

  it('keeps the month being edited', async () => {
    expect(await target(EntryRedirect, { edit: '2026-03' })).toBe(
      '/dashboard/wealth?add=snapshot&edit=2026-03'
    );
  });
});

describe('salary redirect', () => {
  it.each([
    [{}, '/dashboard/income'],
    [{ view: 'tax' }, '/dashboard/income?view=tax'],
    [{ tab: 'tax' }, '/dashboard/income?view=tax'],
    [{ view: 'history' }, '/dashboard/income'],
    [{ add: 'record' }, '/dashboard/income?add=record'],
    [{ view: 'tax', add: 'record' }, '/dashboard/income?view=tax&add=record'],
  ])('%j -> %s', async (params, expected) => {
    expect(await target(SalaryRedirect, params)).toBe(expected);
  });
});

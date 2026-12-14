// @vitest-environment jsdom
import type { CardMapEntry, ExpenseData } from '@/features/expenses';
import type { ImportedExpenseInput } from '@/features/expenses/lib/import-expense';
import { useStatementSave } from '@/features/import-review/hooks/use-statement-save';
import { parseStatementLines } from '@/features/import-review/lib/statement-parser';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ read: vi.fn(), save: vi.fn() }));
vi.mock('@/features/expenses', async () => ({
  ...(await import('@/features/expenses/lib/import-expense')),
  ...(await import('@/features/expenses/constants')),
  getExpenses: api.read,
  getExpensesInRange: api.read,
  insertImportedExpenses: api.save,
}));

const period = { from: '2026-12-01', to: '2026-12-31' };
const MAP: CardMapEntry[] = [
  { walletCard: 'DBS Altitude', bank: 'dbs', cardLabel: 'Altitude 1234' },
];
const HEAD = ['DBS TEST CARDS', 'DATE DESCRIPTION AMOUNT (S$)'];
const BODY = ['NEW TRANSACTIONS TEST USER', '20 DEC EXAMPLE MARKET 12.50'];

function linesOf(...rows: string[]) {
  return [...HEAD, ...BODY, ...rows].map((text, index) => ({
    page: 1,
    line: index + 1,
    text,
  }));
}

function capture(id: string, amount: number, day: string): ExpenseData {
  return {
    id,
    date: `${day}T04:00:00.000Z`,
    type: 'bills',
    item: 'Wallet merchant',
    info: '',
    amount,
    splitType: 'self',
    splits: [],
    capture: { v: 1, card: 'DBS Altitude', at: `${day}T04:00:00Z`, sgd: true },
  };
}

function fixture(lines: string[], initial: string | null) {
  const rows = parseStatementLines(linesOf(...lines), 'dbs', period);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const hook = renderHook(
    ({ label }: { label: string | null }) =>
      useStatementSave(rows, 'dbs', period, {
        cardLabel: label,
        cardMap: MAP,
      }),
    {
      initialProps: { label: initial },
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    }
  );
  return { ...hook, rows };
}

beforeEach(() => {
  vi.clearAllMocks();
  api.read.mockResolvedValue([capture('cap-1', 12.5, '2026-12-20')]);
  api.save.mockImplementation(async (inputs: ImportedExpenseInput[]) =>
    inputs.map(({ id }) => ({ id, status: 'confirmed' }))
  );
});
afterEach(cleanup);

it('matches a row that was checked before a card was picked', async () => {
  const { result, rows, rerender } = fixture(['21 DEC OTHER SHOP 7.00'], null);
  act(() => result.current.selectExpenses(rows));
  await act(() => result.current.compare());
  expect(result.current.pendingCount).toBe(0);
  rerender({ label: 'Altitude 1234' });
  expect(result.current.pendingCount).toBe(2);
  await act(() => result.current.compare());
  expect(result.current.autoMatched).toHaveLength(1);
});

it('drops a match and returns the row to review when the card changes', async () => {
  const { result, rows, rerender } = fixture(
    ['21 DEC OTHER SHOP 7.00'],
    'Altitude 1234'
  );
  act(() => result.current.selectExpenses(rows));
  await act(() => result.current.compare());
  expect(result.current.autoMatched).toHaveLength(1);
  rerender({ label: null });
  expect(result.current.autoMatched).toHaveLength(0);
  expect(result.current.selection).toHaveLength(2);
  expect(result.current.pendingCount).toBe(2);
  await act(() => result.current.compare());
  expect(result.current.autoMatched).toHaveLength(0);
  expect(result.current.reviewed).toBe(true);
});

it('does not let a second same-amount row claim a capture a saved row competes for', async () => {
  const { result, rows, rerender } = fixture(
    ['21 DEC EXAMPLE MARKET 12.50'],
    null
  );
  act(() => result.current.selectExpenses([rows[0]]));
  await act(() => result.current.compare());
  await act(() => result.current.save());
  expect(result.current.attempts[rows[0].id]).toBeDefined();
  rerender({ label: 'Altitude 1234' });
  act(() => result.current.selectExpenses([rows[1]]));
  await act(() => result.current.compare());
  expect(result.current.autoMatched).toHaveLength(0);
});

it('leaves nothing selected and still lists unmatched captures when every row auto-matches', async () => {
  api.read.mockResolvedValue([
    capture('cap-1', 12.5, '2026-12-20'),
    capture('cap-2', 99, '2026-12-10'),
  ]);
  const { result, rows } = fixture([], 'Altitude 1234');
  act(() => result.current.selectExpenses(rows));
  await act(() => result.current.compare());
  expect(result.current.autoMatched).toHaveLength(1);
  expect(result.current.selection).toHaveLength(0);
  expect(result.current.unmatchedCaptures.unmatched.map((e) => e.id)).toEqual([
    'cap-2',
  ]);
});

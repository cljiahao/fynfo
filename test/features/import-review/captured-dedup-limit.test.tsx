// @vitest-environment jsdom
import type { ExpenseData } from '@/features/expenses';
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
  IMPORT_SAVE_LIMIT: 2,
  getExpenses: api.read,
  getExpensesInRange: api.read,
  insertImportedExpenses: api.save,
}));

const period = { from: '2026-12-01', to: '2026-12-31' };
const LINES = [
  'DBS TEST CARDS',
  'DATE DESCRIPTION AMOUNT (S$)',
  'NEW TRANSACTIONS TEST USER',
  '20 DEC EXAMPLE MARKET 12.50',
  '21 DEC OTHER SHOP 7.00',
  '29 DEC LATE SHOP 3.00',
].map((text, index) => ({ page: 1, line: index + 1, text }));

function capture(
  id: string,
  amount: number,
  day: string,
  card = 'DBS Altitude'
): ExpenseData {
  return {
    id,
    date: `${day}T04:00:00.000Z`,
    type: 'bills',
    item: 'Wallet merchant',
    info: '',
    amount,
    splitType: 'self',
    splits: [],
    capture: { v: 1, card, at: `${day}T04:00:00Z`, sgd: true },
  };
}

function fixture() {
  const rows = parseStatementLines(LINES, 'dbs', period);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const hook = renderHook(() => useStatementSave(rows, 'dbs', period), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
  act(() => hook.result.current.selectExpenses(rows));
  return { ...hook, rows, client };
}

beforeEach(() => {
  vi.clearAllMocks();
  api.read.mockResolvedValue([
    capture('cap-1', 12.5, '2026-12-20'),
    capture('cap-2', 99, '2026-12-10'),
    capture('cap-3', 5, '2026-12-30'),
  ]);
  api.save.mockImplementation(async (inputs: ImportedExpenseInput[]) =>
    inputs.map(({ id }) => ({ id, status: 'confirmed' }))
  );
});
afterEach(cleanup);

it('refuses to undo a skip past the selection limit and says why', async () => {
  const { result, rows } = fixture();
  await act(() => result.current.compare());
  const key = result.current.autoMatched[0].row.id;
  act(() => result.current.toggle(rows.find((row) => row.amount === '3.00')!));
  expect(result.current.selection).toHaveLength(2);
  act(() => result.current.undoAutoMatch(key));
  expect(result.current.selection).not.toContain(key);
  expect(result.current.autoMatched).toHaveLength(1);
  expect(result.current.message).toContain('Select up to 2');
});

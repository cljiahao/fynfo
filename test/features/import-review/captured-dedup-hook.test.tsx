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

it('drops a captured duplicate from the save and keeps the others', async () => {
  const { result, rows } = fixture();
  expect(rows).toHaveLength(3);
  await act(() => result.current.compare());
  expect(result.current.autoMatched).toHaveLength(1);
  expect(result.current.autoMatched[0].match).toMatchObject({
    kind: 'auto',
    expenseId: 'cap-1',
  });
  expect(result.current.reviewed).toBe(true);
  await act(() => result.current.save());
  const saved = api.save.mock.calls.flatMap(([inputs]) => inputs);
  expect(saved.map((input: ImportedExpenseInput) => input.cents)).toEqual([
    700, 300,
  ]);
});

it('lists captures no row consumed, with late ones as maybe not posted', async () => {
  const { result } = fixture();
  await act(() => result.current.compare());
  expect(result.current.unmatchedCaptures.unmatched.map((e) => e.id)).toEqual([
    'cap-2',
  ]);
  expect(
    result.current.unmatchedCaptures.maybeNotPosted.map((e) => e.id)
  ).toEqual(['cap-3']);
});

it('returns an undone row to the save as a normal keep', async () => {
  const { result } = fixture();
  await act(() => result.current.compare());
  const key = result.current.autoMatched[0].row.id;
  act(() => result.current.undoAutoMatch(key));
  expect(result.current.autoMatched).toHaveLength(0);
  expect(result.current.resolutionFor(key)).toBe('keep');
  await act(() => result.current.save());
  const saved = api.save.mock.calls.flatMap(([inputs]) => inputs);
  expect(
    saved.map((input: ImportedExpenseInput) => input.cents).sort()
  ).toEqual([1250, 300, 700].sort());
});

function saved(id: string, amount: number, day: string, item: string) {
  return {
    ...capture(id, amount, day),
    item,
    capture: undefined,
  } as ExpenseData;
}

it('skips a quick-added expense that is the single candidate', async () => {
  api.read.mockResolvedValue([saved('qa-1', 7, '2026-12-21', 'Kopi')]);
  const { result } = fixture();
  await act(() => result.current.compare());
  expect(result.current.autoMatched[0].match).toMatchObject({
    kind: 'auto',
    expenseId: 'qa-1',
    captured: false,
  });
  expect(result.current.reviewed).toBe(true);
});

it('flags ambiguous saved expenses, skips by default and never blocks Save', async () => {
  api.read.mockResolvedValue([
    saved('a', 7, '2026-12-21', 'Alpha'),
    saved('b', 7, '2026-12-21', 'Bravo'),
  ]);
  const { result } = fixture();
  await act(() => result.current.compare());
  expect(result.current.autoMatched).toHaveLength(0);
  expect(result.current.selection).toHaveLength(2);
  expect(result.current.reviewed).toBe(true);
  await act(() => result.current.save());
  const sent = api.save.mock.calls.flatMap(([inputs]) => inputs);
  expect(sent.map((input: ImportedExpenseInput) => input.cents).sort()).toEqual(
    [1250, 300].sort()
  );
});

it('keeps a flagged row when the user chooses Keep', async () => {
  api.read.mockResolvedValue([
    saved('a', 7, '2026-12-21', 'Alpha'),
    saved('b', 7, '2026-12-21', 'Bravo'),
  ]);
  const { result, rows } = fixture();
  await act(() => result.current.compare());
  const row = rows.find((entry) => entry.amount === '7.00')!;
  expect(result.current.resolutionFor(row.id)).toBe('skip');
  expect(result.current.matchFor(row.id)).toMatchObject({
    kind: 'saved',
    flag: 'possible',
  });
  act(() => result.current.resolve(row.id, 'keep'));
  expect(result.current.selection).toContain(row.id);
  expect(result.current.reviewed).toBe(true);
});

it('shows no match for a row the user took back', async () => {
  const { result } = fixture();
  await act(() => result.current.compare());
  const key = result.current.autoMatched[0].row.id;
  act(() => result.current.undoAutoMatch(key));
  expect(result.current.matchFor(key)).toBeNull();
  expect(result.current.duplicateCount).toBe(0);
});

it('reads a year of history through the capture window', async () => {
  const { result } = fixture();
  await act(() => result.current.compare());
  expect(api.read).toHaveBeenLastCalledWith('2025-12-31', '2027-01-07');
});

it('keeps a classification mismatch selected instead of skipping it', async () => {
  api.read.mockResolvedValue([
    { ...saved('t', 7, '2026-12-21', 'Alpha'), kind: 'transfer' },
  ]);
  const { result, rows } = fixture();
  await act(() => result.current.compare());
  const row = rows.find((entry) => entry.amount === '7.00')!;
  expect(result.current.matchFor(row.id)).toMatchObject({
    kind: 'saved',
    defaultSkip: false,
  });
  expect(result.current.selection).toContain(row.id);
  expect(result.current.resolutionFor(row.id)).toBeUndefined();
});

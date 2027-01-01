// @vitest-environment jsdom
import type { ExpenseData } from '@/features/expenses';
import type { ImportedExpenseInput } from '@/features/expenses/lib/import-expense';
import { useImportReadiness } from '@/features/import-review/hooks/use-import-readiness';
import { parseStatementLines } from '@/features/import-review/lib/statement-parser';
import type {
  StatementCandidate,
  StatementTotalBlock,
} from '@/features/import-review/types';
import type { MerchantRule } from '@/features/merchant-rules';
import {
  AmountVisibilityProvider,
  useAmountVisibility,
} from '@/features/privacy';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { useState, type ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  read: vi.fn(),
  save: vi.fn(),
  match: vi.fn(),
}));
vi.mock('@/features/expenses', async () => ({
  ...(await import('@/features/expenses/lib/import-expense')),
  ...(await import('@/features/expenses/constants')),
  getExpensesInRange: api.read,
  insertImportedExpenses: api.save,
}));
vi.mock('@/features/import-review/lib/saved-matches', async (original) => {
  const actual =
    await original<
      typeof import('@/features/import-review/lib/saved-matches')
    >();
  api.match.mockImplementation(actual.matchSavedExpenses);
  return { ...actual, matchSavedExpenses: api.match };
});

const period = { from: '2026-12-01', to: '2026-12-31' };
const LINES = [
  'DBS TEST CARDS',
  'DATE DESCRIPTION AMOUNT (S$)',
  'NEW TRANSACTIONS TEST USER',
  '20 DEC EXAMPLE MARKET 12.50',
  '21 DEC OTHER SHOP 7.00',
  '29 DEC LATE SHOP 3.00',
].map((text, index) => ({ page: 1, line: index + 1, text }));

function expense(
  id: string,
  item: string,
  amount: number,
  day: string,
  type: ExpenseData['type'] = 'food_drink'
): ExpenseData {
  return {
    id,
    date: `${day}T04:00:00.000Z`,
    type,
    item,
    info: '',
    amount,
    splitType: 'self',
    splits: [],
  };
}

const HISTORY = [
  expense('h1', 'Example Market', 40, '2026-06-01'),
  expense('h2', 'Other Shop', 50, '2026-05-01', 'shopping'),
];

type Rulebook = Parameters<typeof useImportReadiness>[0]['rulebook'];

/** A saved record with the built-in list switched as given. */
const record = (builtInMerchants?: boolean): Rulebook['book'] => ({
  id: 'book',
  revision: '1',
  version: 2,
  payload: {
    schemaVersion: 2,
    requestId: 'request',
    rules: [],
    dismissed: [],
    ...(builtInMerchants === undefined ? {} : { builtInMerchants }),
  },
});

interface Options {
  blocks?: StatementTotalBlock[];
  lines?: typeof LINES;
  stage?: Rulebook['stage'];
  book?: Rulebook['book'];
}

function setup({
  blocks = [],
  lines = LINES,
  stage = 'ready',
  book = null,
}: Options = {}) {
  const parsed = parseStatementLines(lines, 'dbs', period);
  const client = new QueryClient();
  const hook = renderHook(
    ({ rules, book }: { rules: MerchantRule[]; book: Rulebook['book'] }) => {
      const [rows, setRows] = useState<StatementCandidate[]>(parsed);
      const importing = useImportReadiness({
        rows,
        setRows,
        bank: 'dbs',
        period,
        totalBlocks: blocks,
        rulebook: { stage, rules, book },
      });
      return { importing, rows, setRows, privacy: useAmountVisibility() };
    },
    {
      initialProps: { rules: [] as MerchantRule[], book },
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>
          <AmountVisibilityProvider>{children}</AmountVisibilityProvider>
        </QueryClientProvider>
      ),
    }
  );
  const [market, shop, late] = parsed.map((row) => row.id);
  const current = () => hook.result.current.importing;
  const row = (id: string) =>
    hook.result.current.rows.find((entry) => entry.id === id)!;
  const edit = (id: string, change: Partial<StatementCandidate>) =>
    act(() =>
      hook.result.current.setRows((rows) =>
        rows.map((entry) => (entry.id === id ? { ...entry, ...change } : entry))
      )
    );
  const checked = () =>
    waitFor(() => expect(current().checkState).toBe('done'));
  const sent = () =>
    api.save.mock.calls
      .flatMap(([inputs]) => inputs as ImportedExpenseInput[])
      .map((input) => input.cents);
  return { ...hook, market, shop, late, current, row, edit, checked, sent };
}

beforeEach(() => {
  api.read.mockReset().mockResolvedValue(HISTORY);
  api.match.mockClear();
  api.save
    .mockReset()
    .mockImplementation(async (inputs: ImportedExpenseInput[]) =>
      inputs.map(({ id }) => ({ id, status: 'confirmed' }))
    );
});
afterEach(cleanup);

it('checks once by itself, applies history and ticks the ready rows', async () => {
  const t = setup();
  await t.checked();
  await waitFor(() =>
    expect(t.current().selection).toEqual([t.market, t.shop])
  );
  expect(api.read).toHaveBeenCalledTimes(1);
  expect(api.read).toHaveBeenCalledWith('2025-12-31', '2027-01-07');
  expect(t.row(t.market).category).toBe('food_drink');
  expect(t.row(t.market).manualMerchant.category).toBe(false);
  expect(t.current().needsYou.map(({ row }) => row.id)).toEqual([t.late]);
  expect(t.current().groups).toHaveLength(1);
  expect(t.current().readyCount).toBe(2);
  expect(t.current().readyTotal).toBe(19.5);
  // Categories do not feed matching, so applying them needs no recheck.
  expect(t.current().pendingCount).toBe(0);
});

it('matches only the duplicate window but finds duplicates on unticked rows', async () => {
  api.read.mockResolvedValue([
    ...HISTORY,
    expense('a', 'Alpha', 7, '2026-12-21'),
    expense('b', 'Bravo', 7, '2026-12-21'),
  ]);
  const t = setup();
  await t.checked();
  expect(
    (api.match.mock.calls[0][1] as ExpenseData[]).map(({ id }) => id)
  ).toEqual(['a', 'b']);
  expect(t.current().selection).not.toContain(t.shop);
  expect(t.current().matchFor(t.shop)).toMatchObject({ kind: 'saved' });
});

it('keeps his ticks through a rule pass, a recheck and hide then show', async () => {
  const t = setup();
  await waitFor(() => expect(t.current().selection).toHaveLength(2));
  act(() => t.current().toggle(t.row(t.market)));
  act(() => t.current().toggle(t.row(t.late)));
  const mine = [t.shop, t.late];
  t.rerender({
    book: null,
    rules: [
      {
        id: 'r1',
        label: 'Market',
        enabled: true,
        matchMode: 'exact',
        matchTexts: ['EXAMPLE MARKET'],
        bank: 'dbs',
        displayName: 'The Market',
        category: 'transport',
      },
    ],
  });
  await waitFor(() => expect(t.row(t.market).description).toBe('The Market'));
  expect(t.row(t.market).category).toBe('transport');
  await act(() => t.current().compare());
  expect(t.current().selection).toEqual(mine);
  act(() => t.result.current.privacy.hideAmounts());
  expect(t.current().checkState).toBe('idle');
  act(() => t.result.current.privacy.showAmounts());
  await t.checked();
  expect(t.current().selection).toEqual(mine);
});

it.each([
  ['a total differs', 'mismatch'],
  ['the read fails', 'failed'],
])('ticks nothing when %s', async (_name, kind) => {
  if (kind === 'failed') api.read.mockRejectedValue(new Error('down'));
  const rows = parseStatementLines(LINES, 'dbs', period);
  const t = setup({
    blocks:
      kind === 'mismatch'
        ? [{ totalCents: 1, rowIds: rows.map((row) => row.id) }]
        : [],
  });
  await waitFor(() =>
    expect(t.current().checkState).toBe(kind === 'failed' ? 'failed' : 'done')
  );
  expect(t.current().selection).toEqual([]);
  // A failed read does not start itself again.
  expect(api.read).toHaveBeenCalledTimes(1);
  api.read.mockResolvedValue(HISTORY);
  await act(async () => t.current().retryCheck());
  expect(api.read).toHaveBeenCalledTimes(2);
});

it('applies a group decision to rows not set by hand and ticks them', async () => {
  api.read.mockResolvedValue([]);
  const t = setup();
  await t.checked();
  t.edit(t.shop, {
    category: 'bills',
    manualMerchant: { description: false, category: true },
  });
  act(() => t.current().toggle(t.row(t.late)));
  act(() => t.current().toggle(t.row(t.late)));
  act(() =>
    t.current().decideGroup([t.market, t.shop, t.late], 'entertainment')
  );
  await waitFor(() => expect(t.current().selection).toHaveLength(3));
  expect(t.row(t.market).category).toBe('entertainment');
  expect(t.row(t.market).manualMerchant.category).toBe(true);
  expect(t.row(t.late).category).toBe('entertainment');
  expect(t.row(t.shop).category).toBe('bills');
  expect(api.read).toHaveBeenCalledTimes(1);
});

it('ticks a row that becomes ready after a fix without another read', async () => {
  const t = setup();
  await t.checked();
  t.edit(t.late, { description: 'Other Shop' });
  await waitFor(() => expect(t.current().selection).toContain(t.late));
  expect(t.row(t.late).category).toBe('shopping');
  expect(api.read).toHaveBeenCalledTimes(1);
});

it('unticks its own tick when the row stops being ready', async () => {
  const t = setup();
  await waitFor(() => expect(t.current().selection).toHaveLength(2));
  t.edit(t.market, {
    description: 'Somewhere new',
    originalDescription: 'Somewhere new',
  });
  await waitFor(() => expect(t.current().selection).toEqual([t.shop]));
  expect(t.row(t.market).category).toBe('other');
});

it('rechecks a changed row on Save and saves in the same press', async () => {
  const t = setup();
  await waitFor(() => expect(t.current().selection).toHaveLength(2));
  t.edit(t.shop, { amount: '8.00' });
  await act(() => t.current().save());
  expect(api.read).toHaveBeenCalledTimes(2);
  // The unticked row is never sent.
  expect(t.sent()).toEqual([1250, 800]);
});

it('stops Save on a new match and keeps the row ticked', async () => {
  const t = setup();
  await waitFor(() => expect(t.current().selection).toHaveLength(2));
  t.edit(t.shop, { amount: '8.00' });
  api.read.mockResolvedValue([
    ...HISTORY,
    expense('dup', 'Other Shop', 8, '2026-12-21'),
  ]);
  await act(() => t.current().save());
  expect(api.save).not.toHaveBeenCalled();
  expect(t.current().blockedRowIds).toEqual([t.shop]);
  expect(t.current().selection).toEqual([t.market, t.shop]);
  expect(t.current().needsYou.map(({ row }) => row.id)).toContain(t.shop);
  await act(() => t.current().save());
  expect(t.sent()).toEqual([1250, 800]);
});

it('leaves a row off the needs-you list once he has ticked or skipped it', async () => {
  api.read.mockResolvedValue([]);
  const t = setup();
  await t.checked();
  act(() => t.current().toggle(t.row(t.market)));
  act(() => t.current().resolve(t.shop, 'skip'));
  expect(t.current().needsYou.map(({ row }) => row.id)).toEqual([t.late]);
  expect(t.current().readyRows.map((row) => row.id)).toEqual([t.market]);
});

it.each([
  ['a total differs', 'mismatch'],
  ['the read fails', 'failed'],
])('ticks a group decision even when %s', async (_name, kind) => {
  api.read.mockReset();
  if (kind === 'failed') api.read.mockRejectedValue(new Error('down'));
  else api.read.mockResolvedValue([]);
  const rows = parseStatementLines(LINES, 'dbs', period);
  const t = setup({
    blocks:
      kind === 'mismatch'
        ? [{ totalCents: 1, rowIds: rows.map((row) => row.id) }]
        : [],
  });
  await waitFor(() =>
    expect(t.current().checkState).toBe(kind === 'failed' ? 'failed' : 'done')
  );
  act(() => t.current().decideGroup([t.market, t.shop], 'entertainment'));
  expect(t.current().selection).toEqual([t.market, t.shop]);
  expect(t.row(t.market).category).toBe('entertainment');
});

it('keeps the known category on a row flagged for another reason', async () => {
  api.read.mockResolvedValue([
    ...HISTORY,
    expense('dup', 'Lookalike', 12.5, '2026-12-20'),
  ]);
  const t = setup();
  await t.checked();
  expect(t.current().readiness.get(t.market)).toMatchObject({
    reason: 'duplicate',
  });
  await waitFor(() => expect(t.row(t.market).category).toBe('food_drink'));
  expect(t.row(t.market).manualMerchant.category).toBe(false);
});

it('keeps a lookalike skipped by the check on the needs-you list', async () => {
  api.read.mockResolvedValue([
    ...HISTORY,
    expense('same', 'Alpha', 12.5, '2026-12-20'),
    expense('same2', 'Bravo', 12.5, '2026-12-20'),
  ]);
  const t = setup();
  await t.checked();
  await waitFor(() => expect(t.current().resolutionFor(t.market)).toBe('skip'));
  expect(t.current().needsYou.map(({ row }) => row.id)).toContain(t.market);
  act(() => t.current().resolve(t.market, 'skip'));
  expect(t.current().needsYou.map(({ row }) => row.id)).not.toContain(t.market);
});

it('ticks a row again once an edit that broke it is fixed', async () => {
  const t = setup();
  await waitFor(() => expect(t.current().selection).toHaveLength(2));
  t.edit(t.market, { amount: '13.' });
  await waitFor(() => expect(t.current().selection).toEqual([t.shop]));
  t.edit(t.market, { amount: '13.50' });
  await waitFor(() => expect(t.current().selection).toContain(t.market));
});

it('keeps his own untick through the same edit', async () => {
  const t = setup();
  await waitFor(() => expect(t.current().selection).toHaveLength(2));
  act(() => t.current().toggle(t.row(t.market)));
  t.edit(t.market, { amount: '13.' });
  t.edit(t.market, { amount: '13.50' });
  await waitFor(() => expect(t.current().matchFor(t.market)).toBeNull());
  expect(t.current().selection).toEqual([t.shop]);
  expect(t.current().readyCount).toBe(1);
  expect(t.current().readyTotal).toBe(7);
});

it('applies history after a Save read succeeds where the check failed', async () => {
  api.read.mockRejectedValueOnce(new Error('down'));
  const t = setup();
  await waitFor(() => expect(t.current().checkState).toBe('failed'));
  act(() => t.current().toggle(t.row(t.market)));
  await act(() => t.current().save());
  // Only the line he ticked is sent.
  expect(t.sent()).toEqual([1250]);
  expect(t.current().checkState).toBe('done');
  await waitFor(() => expect(t.row(t.shop).category).toBe('shopping'));
});

it('leaves a group choice alone while a check runs', async () => {
  api.read.mockResolvedValue([]);
  const t = setup();
  await t.checked();
  let finish!: (value: ExpenseData[]) => void;
  api.read.mockImplementationOnce(
    () => new Promise((resolve) => (finish = resolve))
  );
  act(() => t.current().retryCheck());
  act(() => t.current().decideGroup([t.market], 'entertainment'));
  expect(t.row(t.market).category).toBe('other');
  expect(t.row(t.market).manualMerchant.category).toBe(false);
  await act(async () => finish([]));
  act(() => t.current().decideGroup([t.market], 'entertainment'));
  expect(t.current().selection).toEqual([t.market]);
});

const LISTED = [
  'DBS TEST CARDS',
  'DATE DESCRIPTION AMOUNT (S$)',
  'NEW TRANSACTIONS TEST USER',
  '20 DEC KFC EXAMPLE 12.50',
  '21 DEC STARBUCKS EXAMPLE 7.00',
  '29 DEC LATE SHOP 3.00',
].map((text, index) => ({ page: 1, line: index + 1, text }));

const listed = (options: Options = {}, saved: ExpenseData[] = []) => {
  // The check starts on render, so the saved read is set first.
  api.read.mockResolvedValue(saved);
  return setup({ lines: LISTED, ...options });
};

const rule = (
  id: string,
  category: MerchantRule['category']
): MerchantRule => ({
  id,
  label: id,
  enabled: true,
  matchMode: 'contains',
  matchTexts: ['KFC'],
  bank: 'dbs',
  displayName: 'KFC EXAMPLE',
  category,
});

it.each([
  ['no rulebook record', null],
  ['a record without the switch', record()],
])('ticks rows only the built-in list knows, with %s', async (_name, book) => {
  const t = listed({ book });
  await waitFor(() =>
    expect(t.current().selection).toEqual([t.market, t.shop])
  );
  expect(t.row(t.market).category).toBe('food_drink');
  expect(t.row(t.market).manualMerchant.category).toBe(false);
  expect(t.row(t.market).description).toBe(t.row(t.market).originalDescription);
  expect(t.row(t.late).category).toBe('other');
  expect(t.current().needsYou.map(({ row }) => row.id)).toEqual([t.late]);
});

it.each([
  ['switched off', { book: record(false) }],
  ['the rulebook cannot be read', { stage: 'error' as const }],
])('does not use the built-in list when %s', async (_name, options) => {
  const t = listed(options);
  await t.checked();
  expect(t.current().selection).toEqual([]);
  expect(t.current().needsYou).toHaveLength(3);
  expect(t.row(t.market).category).toBe('other');
});

it('takes the list category back when the list is switched off', async () => {
  const t = listed();
  await waitFor(() => expect(t.current().selection).toHaveLength(2));
  t.rerender({ rules: [], book: record(false) });
  await waitFor(() => expect(t.current().selection).toEqual([]));
  expect(t.row(t.market).category).toBe('other');
});

it('does not use the built-in list when history cannot be read', async () => {
  api.read.mockRejectedValue(new Error('down'));
  const t = setup({ lines: LISTED });
  await waitFor(() => expect(t.current().checkState).toBe('failed'));
  expect(t.current().selection).toEqual([]);
  expect(t.current().needsYou).toHaveLength(3);
  expect(t.row(t.market).category).toBe('other');
});

it('puts history before the list and still asks when history is mixed', async () => {
  const t = listed({}, [
    expense('h1', 'KFC Example', 40, '2026-06-01', 'shopping'),
    expense('h2', 'Starbucks Example', 50, '2026-05-01', 'shopping'),
    expense('h3', 'Starbucks Example', 60, '2026-05-02', 'bills'),
  ]);
  await waitFor(() => expect(t.current().selection).toEqual([t.market]));
  expect(t.row(t.market).category).toBe('shopping');
  expect(t.current().readiness.get(t.shop)).toMatchObject({
    reason: 'mixed-history',
  });
  expect(t.row(t.shop).category).toBe('other');
});

it('asks on a rule conflict and lets a rule without a category through', async () => {
  const t = listed();
  await waitFor(() => expect(t.current().selection).toHaveLength(2));
  t.rerender({
    rules: [rule('a', 'transport'), rule('b', 'shopping')],
    book: null,
  });
  await waitFor(() =>
    expect(t.current().readiness.get(t.market)).toMatchObject({
      reason: 'rule-conflict',
    })
  );
  await waitFor(() => expect(t.row(t.market).category).toBe('other'));
  t.rerender({ rules: [rule('a', null)], book: null });
  await waitFor(() => expect(t.row(t.market).category).toBe('food_drink'));
  expect(t.current().readiness.get(t.market)).toMatchObject({
    status: 'ready',
  });
});

it('keeps a hand-set category on a listed row', async () => {
  const t = listed();
  await t.checked();
  t.edit(t.market, {
    category: 'bills',
    manualMerchant: { description: false, category: true },
  });
  await waitFor(() => expect(t.current().selection).toContain(t.market));
  expect(t.row(t.market).category).toBe('bills');
});

it('pre-fills duplicate and scanned rows without making them ready', async () => {
  const t = listed({}, [expense('a', 'Alpha', 12.5, '2026-12-20')]);
  await t.checked();
  t.edit(t.shop, { confidence: 90 });
  await waitFor(() =>
    expect(t.current().readiness.get(t.shop)).toMatchObject({
      reason: 'scanned',
    })
  );
  expect(t.current().readiness.get(t.market)).toMatchObject({
    reason: 'duplicate',
  });
  expect(t.row(t.market).category).toBe('food_drink');
  expect(t.row(t.shop).category).toBe('food_drink');
  expect(t.current().selection).not.toContain(t.market);
  expect(t.current().selection).not.toContain(t.shop);
});

// @vitest-environment jsdom
import { ExpenseTable } from '@/features/expenses/components/expense-table';
import type { ExpenseData } from '@/features/expenses/types';
import {
  AmountVisibilityProvider,
  AmountVisibilityToggle,
} from '@/features/privacy';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@testing-library/jest-dom/vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const actions = vi.hoisted(() => ({
  getExpenses: vi.fn(),
  getDistinctPeople: vi.fn(),
  upsertExpense: vi.fn(),
  deleteExpense: vi.fn(),
  settleSplit: vi.fn(),
  settleMonthSplits: vi.fn(),
}));
const notices = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('@/features/expenses/actions/expense-actions', () => actions);
vi.mock('sonner', () => ({ toast: notices }));

const record = (over: Partial<ExpenseData>): ExpenseData => ({
  id: over.item ?? 'x',
  date: '2026-10-05',
  type: 'food_drink',
  item: '',
  info: '',
  amount: 10,
  splitType: 'self',
  splits: [],
  ...over,
});

const rows: ExpenseData[] = [
  record({
    item: 'Noodles',
    info: 'team lunch',
    amount: 12.5,
    splitType: 'shared',
    splits: [{ person: 'Robin', amount: 5, settled: false }],
  }),
  record({
    item: 'Return',
    type: 'shopping',
    kind: 'refund',
    date: '2026-09-02',
  }),
  record({ item: 'Moved', kind: 'transfer', amount: 77, date: '2026-08-03' }),
  record({ item: 'Payoff', kind: 'card_repayment', amount: 88 }),
];

const items = () =>
  screen
    .queryAllByPlaceholderText('Brand')
    .map((input) => (input as HTMLInputElement).value)
    .sort();

const search = () => screen.getByRole('textbox', { name: 'Search expenses' });

async function mount(data: ExpenseData[] = rows) {
  actions.getExpenses.mockResolvedValue(data);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <AmountVisibilityProvider>
        <AmountVisibilityToggle />
        <ExpenseTable />
      </AmountVisibilityProvider>
    </QueryClientProvider>
  );
  await screen.findByRole('table');
}

async function choose(control: string, option: string) {
  await userEvent.click(screen.getByRole('combobox', { name: control }));
  await userEvent.click(screen.getByRole('option', { name: option }));
}

async function chooseInFilters(control: string, option: string) {
  await userEvent.click(screen.getByRole('button', { name: /^Filters/ }));
  // Each row has its own Split control, so look inside the popover.
  await userEvent.click(
    within(screen.getByRole('dialog')).getByRole('combobox', { name: control })
  );
  await userEvent.click(screen.getByRole('option', { name: option }));
  await userEvent.keyboard('{Escape}');
}

async function markTransfer(item: string) {
  const row = screen.getByDisplayValue(item).closest('tr')!;
  const kind = row.querySelector<HTMLElement>('[aria-label="Kind"]')!;
  await userEvent.click(kind);
  await userEvent.click(screen.getByRole('option', { name: 'Transfer' }));
  fireEvent.keyDown(screen.getByDisplayValue(item), { key: 'Enter' });
}

beforeEach(() => {
  for (const [name, value] of [
    ['hasPointerCapture', () => false],
    ['releasePointerCapture', () => undefined],
    ['scrollIntoView', () => undefined],
  ] as const)
    Object.defineProperty(HTMLElement.prototype, name, {
      configurable: true,
      value,
    });
  vi.resetAllMocks();
  actions.getDistinctPeople.mockResolvedValue([]);
  actions.upsertExpense.mockResolvedValue(undefined);
});
afterEach(cleanup);

describe('transactions search and filters', { timeout: 30_000 }, () => {
  it('matches every word in any order, amounts and split people', async () => {
    await mount();
    for (const query of ['lunch NOOD', '12.5', 'robin drink']) {
      await userEvent.type(search(), query);
      expect(items()).toEqual(['Noodles']);
      await userEvent.click(
        screen.getByRole('button', { name: 'Clear search' })
      );
      expect(search()).toHaveValue('');
    }
    await userEvent.type(search(), 'noodles absent');
    expect(
      screen.getByText('No expenses match your filters.')
    ).toBeInTheDocument();
  });

  it('hides transfers and repayments by default and keeps refunds', async () => {
    await mount();
    expect(items()).toEqual(['Noodles', 'Return']);
    await chooseInFilters('Show', 'Transfers and repayments');
    expect(items()).toEqual(['Moved', 'Payoff']);
    await chooseInFilters('Show', 'Everything');
    expect(items()).toEqual(['Moved', 'Noodles', 'Payoff', 'Return']);
  });

  it('offers every recorded month, newest first, and filters by it', async () => {
    await mount();
    await userEvent.click(screen.getByRole('combobox', { name: 'Month' }));
    expect(
      screen.getAllByRole('option').map((option) => option.textContent)
    ).toEqual(['All time', 'Oct 2026', 'Sep 2026', 'Aug 2026']);
    await userEvent.click(screen.getByRole('option', { name: 'Sep 2026' }));
    expect(items()).toEqual(['Return']);
  });

  it('counts the popover filters and clears every filter', async () => {
    await mount();
    await userEvent.type(search(), 'noodles');
    await choose('Category', 'Food & Drink');
    await choose('Month', 'Oct 2026');
    await chooseInFilters('Split', 'Shared');
    await chooseInFilters('Show', 'Everything');
    expect(screen.getByRole('button', { name: /^Filters/ })).toHaveTextContent(
      '2'
    );
    await userEvent.click(screen.getByRole('button', { name: /^Filters/ }));
    await userEvent.click(
      screen.getByRole('button', { name: 'Clear filters' })
    );
    await userEvent.keyboard('{Escape}');
    expect(search()).toHaveValue('');
    expect(
      screen.getByRole('combobox', { name: 'Category' })
    ).toHaveTextContent('All categories');
    expect(screen.getByRole('combobox', { name: 'Month' })).toHaveTextContent(
      'All time'
    );
    expect(
      screen.getByRole('button', { name: /^Filters/ })
    ).not.toHaveTextContent(/\d/);
    expect(items()).toEqual(['Noodles', 'Return']);
  });

  const tapped = [
    record({
      item: 'Tapped',
      capture: {
        v: 1,
        card: 'DBS Altitude',
        at: '2026-10-05T12:00:00Z',
        sgd: true,
      },
    }),
    record({ item: 'Typed' }),
  ];

  it('counts and clears the source filter', async () => {
    await mount(tapped);
    const filtersButton = () =>
      screen.getByRole('button', { name: /^Filters/ });
    await chooseInFilters('Source', 'Captured');
    expect(items()).toEqual(['Tapped']);
    expect(filtersButton()).toHaveTextContent('1');
    await chooseInFilters('Source', 'Not captured');
    expect(items()).toEqual(['Typed']);
    await userEvent.click(filtersButton());
    await userEvent.click(
      screen.getByRole('button', { name: 'Clear filters' })
    );
    await userEvent.keyboard('{Escape}');
    expect(filtersButton()).not.toHaveTextContent(/\d/);
    expect(items()).toEqual(['Tapped', 'Typed']);
  });

  it('applies the source filter while amounts are hidden', async () => {
    await mount(tapped);
    await chooseInFilters('Source', 'Captured');
    await userEvent.click(screen.getByRole('button', { name: 'Hide amounts' }));
    expect(screen.getAllByPlaceholderText('Brand')).toHaveLength(1);
    expect(screen.getByTitle('Captured from Apple Pay')).toBeInTheDocument();
    expect(legend()).toBeInTheDocument();
    await chooseInFilters('Source', 'Not captured');
    expect(screen.getAllByPlaceholderText('Brand')).toHaveLength(1);
    expect(screen.queryByText('Captured from Apple Pay')).toBeNull();
  });

  const legend = () =>
    screen.queryByText('Captured from Apple Pay', { selector: 'p' });

  it('explains the captured line only while a captured row is on the page', async () => {
    await mount(tapped);
    expect(legend()).toBeInTheDocument();
    await chooseInFilters('Source', 'Not captured');
    expect(legend()).toBeNull();
  });

  it('shows no captured legend when nothing was captured', async () => {
    await mount([record({ item: 'Typed' })]);
    expect(legend()).toBeNull();
  });

  it('returns to the first page on every filter change', async () => {
    await mount(
      Array.from({ length: 30 }, (_, index) =>
        record({ item: `Snack ${index}`, splitType: 'self' })
      )
    );
    const changes = [
      () => userEvent.type(search(), 's'),
      () =>
        userEvent.click(screen.getByRole('button', { name: 'Clear search' })),
      () => choose('Category', 'Food & Drink'),
      () => choose('Month', 'Oct 2026'),
      () => chooseInFilters('Split', 'Self'),
      () => chooseInFilters('Show', 'Everything'),
      async () => {
        await userEvent.click(screen.getByRole('button', { name: /^Filters/ }));
        await userEvent.click(
          screen.getByRole('button', { name: 'Clear filters' })
        );
        await userEvent.keyboard('{Escape}');
      },
    ];
    for (const change of changes) {
      await userEvent.click(screen.getByRole('button', { name: /next/i }));
      expect(screen.getByLabelText('Page')).toHaveValue(2);
      await change();
      expect(screen.getByLabelText('Page')).toHaveValue(1);
    }
  }, 60_000);

  it('says how many matches sit among hidden rows and shows them', async () => {
    await mount();
    await userEvent.type(search(), 'moved');
    expect(
      screen.getByText('1 match is hidden in transfers and repayments.')
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Show' }));
    expect(items()).toEqual(['Moved']);
  });

  it('does not apply or count a search while amounts are hidden', async () => {
    await mount();
    await userEvent.type(search(), 'moved');
    await userEvent.click(screen.getByRole('button', { name: 'Hide amounts' }));
    expect(search()).toBeDisabled();
    expect(search()).toHaveValue('');
    expect(screen.queryByText(/hidden in transfers/)).not.toBeInTheDocument();
    expect(screen.getAllByPlaceholderText('Brand')).toHaveLength(2);
  });
});

describe('saving a row as a hidden kind', { timeout: 30_000 }, () => {
  it('keeps the row until the save succeeds, then offers to show it', async () => {
    let finish!: () => void;
    actions.upsertExpense.mockReturnValue(
      new Promise<void>((resolve) => {
        finish = resolve;
      })
    );
    await mount();
    await markTransfer('Noodles');
    await waitFor(() => expect(actions.upsertExpense).toHaveBeenCalled());
    expect(screen.getByDisplayValue('Noodles')).toBeInTheDocument();
    await act(async () => finish());
    await waitFor(() => expect(items()).toEqual(['Return']));
    expect(notices.success).toHaveBeenCalledWith(
      'Expense saved and moved out of this list',
      { action: expect.objectContaining({ label: 'Show' }) }
    );
    const [, options] = notices.success.mock.calls[0];
    act(() => options.action.onClick());
    await waitFor(() =>
      expect(items()).toEqual(['Moved', 'Noodles', 'Payoff', 'Return'])
    );
  });

  it('shows the saved values when the row remounts during the save', async () => {
    let finish!: () => void;
    actions.upsertExpense.mockReturnValue(
      new Promise<void>((resolve) => {
        finish = resolve;
      })
    );
    await mount();
    fireEvent.change(screen.getByDisplayValue('Noodles'), {
      target: { value: 'Ramen' },
    });
    fireEvent.keyDown(screen.getByDisplayValue('Ramen'), { key: 'Enter' });
    await waitFor(() => expect(actions.upsertExpense).toHaveBeenCalled());
    fireEvent.change(search(), { target: { value: 'absent' } });
    expect(items()).toEqual([]);
    fireEvent.change(search(), { target: { value: '' } });
    await act(async () => finish());
    expect(items()).toEqual(['Ramen', 'Return']);
  });

  it('keeps the row and its typed values when the save fails', async () => {
    let fail!: (error: Error) => void;
    actions.upsertExpense.mockReturnValue(
      new Promise<void>((_resolve, reject) => {
        fail = reject;
      })
    );
    await mount();
    fireEvent.change(screen.getByDisplayValue('team lunch'), {
      target: { value: 'typed note' },
    });
    await markTransfer('Noodles');
    await waitFor(() => expect(actions.upsertExpense).toHaveBeenCalled());
    await act(async () => fail(new Error('failed')));
    await waitFor(() =>
      expect(notices.error).toHaveBeenCalledWith('Failed to save expense')
    );
    const row = screen.getByDisplayValue('Noodles').closest('tr')!;
    expect(screen.getByDisplayValue('typed note')).toBeInTheDocument();
    expect(row.querySelector('[aria-label="Kind"]')).toHaveTextContent(
      'Transfer'
    );
  });
});

// @vitest-environment jsdom
import {
  ExpenseEntry,
  type ExpenseAddMode,
} from '@/features/expenses/components/expense-entry';
import { ExpenseTable } from '@/features/expenses/components/expense-table';
import { filtersHiding } from '@/features/expenses/lib/expense-table';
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
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const actions = vi.hoisted(() => ({
  getExpenses: vi.fn(),
  getDistinctPeople: vi.fn(),
  upsertExpense: vi.fn(),
  deleteExpense: vi.fn(),
  settleSplit: vi.fn(),
  settleMonthSplits: vi.fn(),
}));
const notices = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
}));
vi.mock('@/features/expenses/actions/expense-actions', () => actions);
vi.mock('sonner', () => ({ toast: notices }));
vi.mock('@/features/import-review', () => ({ StatementReview: () => null }));
vi.mock('@/features/merchant-rules', () => ({
  MerchantRulesButton: () => null,
}));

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
const many = Array.from({ length: 30 }, (_, index) =>
  record({
    item: `Row${index}`,
    date: `2026-10-${String(30 - index).padStart(2, '0')}`,
  })
);
const rows = [
  ...many,
  record({ item: 'Moved', kind: 'transfer', date: '2026-08-03' }),
];

const scrolled = vi.fn();

function mount(ui: ReactElement, data: ExpenseData[] = rows) {
  actions.getExpenses.mockResolvedValue(data);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const wrap = (node: ReactElement) => (
    <QueryClientProvider client={client}>
      <AmountVisibilityProvider>
        <AmountVisibilityToggle />
        {node}
      </AmountVisibilityProvider>
    </QueryClientProvider>
  );
  const view = render(wrap(ui));
  return {
    client,
    rerender: (node: ReactElement) => view.rerender(wrap(node)),
  };
}

const row = (id: string) => document.getElementById(`expense-row-${id}`);
const landed = (id: string) =>
  waitFor(() => expect(row(id)).toHaveFocus(), { timeout: 5000 });

beforeEach(() => {
  for (const [name, value] of [
    ['hasPointerCapture', () => false],
    ['releasePointerCapture', () => undefined],
    ['scrollIntoView', scrolled],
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

// First in the file: once any test sets up user-event, it rewrites a number
// box's "3.50" to "3.5".
describe('row amount', { timeout: 30_000 }, () => {
  it('shows cents at rest without reformatting what is being typed', async () => {
    mount(<ExpenseTable />, [record({ item: 'Kopi', amount: 2.5 })]);
    const box = () => screen.getByRole('spinbutton', { name: 'Amount (SGD)' });
    await screen.findByRole('table');
    expect((box() as HTMLInputElement).value).toBe('2.50');
    fireEvent.focus(box());
    fireEvent.blur(box());
    expect(actions.upsertExpense).not.toHaveBeenCalled();
    fireEvent.focus(box());
    fireEvent.change(box(), { target: { value: '3' } });
    expect((box() as HTMLInputElement).value).toBe('3');
    fireEvent.change(box(), { target: { value: '3.5' } });
    expect((box() as HTMLInputElement).value).toBe('3.5');
    fireEvent.blur(box());
    expect((box() as HTMLInputElement).value).toBe('3.50');
  });
});

describe('filtersHiding', () => {
  const filters = {
    searchQuery: 'row1',
    typeFilter: 'shopping',
    splitFilter: 'all',
    monthFilter: '2026-10',
    showFilter: 'spending' as const,
  };

  it('relaxes only the filters that keep the record out', () => {
    expect(filtersHiding(record({ item: 'Row1' }), filters)).toEqual({
      typeFilter: 'all',
    });
    expect(
      filtersHiding(
        record({ item: 'Moved', kind: 'transfer', date: '2026-08-03' }),
        filters
      )
    ).toEqual({
      searchQuery: '',
      typeFilter: 'all',
      monthFilter: 'all',
      showFilter: 'all',
    });
  });
});

describe('opening the table at one expense', { timeout: 30_000 }, () => {
  it('turns to its page, focuses, scrolls and highlights it, then reports done', async () => {
    const done = vi.fn();
    mount(<ExpenseTable target="Row28" onTargetDone={done} />);
    await landed('Row28');
    expect(row('Row28')).toHaveAttribute('data-highlighted', 'true');
    expect(scrolled).toHaveBeenCalledWith({
      block: 'center',
      behavior: 'smooth',
    });
    expect(done).toHaveBeenCalledOnce();
    await waitFor(
      () => expect(row('Row28')).not.toHaveAttribute('data-highlighted'),
      { timeout: 5000 }
    );
    act(() => row('Row28')!.blur());
    expect(row('Row28')).not.toHaveAttribute('tabindex');
    expect(actions.upsertExpense).not.toHaveBeenCalled();
  });

  it('clears the filters hiding it and works a second time', async () => {
    const view = mount(<ExpenseTable />);
    const search = await screen.findByRole('textbox', {
      name: 'Search expenses',
    });
    await userEvent.type(search, 'Row3');
    view.rerender(<ExpenseTable target="Moved" />);
    await landed('Moved');
    expect(search).toHaveValue('');
    view.rerender(<ExpenseTable target={null} />);
    act(() => row('Moved')!.blur());
    view.rerender(<ExpenseTable target="Moved" />);
    await landed('Moved');
  });

  it('clears the source filter to show the target', async () => {
    const tapped = record({
      item: 'Tapped',
      capture: {
        v: 1,
        card: 'DBS Altitude',
        at: '2026-10-05T12:00:00Z',
        sgd: true,
      },
    });
    const view = mount(<ExpenseTable />, [tapped, record({ item: 'Typed' })]);
    await screen.findByRole('table');
    const filtersButton = () =>
      screen.getByRole('button', { name: /^Filters/ });
    await userEvent.click(filtersButton());
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('combobox', {
        name: 'Source',
      })
    );
    await userEvent.click(screen.getByRole('option', { name: 'Captured' }));
    await userEvent.keyboard('{Escape}');
    expect(row('Typed')).toBeNull();
    view.rerender(<ExpenseTable target="Typed" />);
    await landed('Typed');
    expect(filtersButton()).not.toHaveTextContent(/\d/);
  });

  it('ignores Enter on the focused row itself', async () => {
    mount(<ExpenseTable target="Row0" />);
    await landed('Row0');
    fireEvent.keyDown(row('Row0')!, { key: 'Enter' });
    expect(actions.upsertExpense).not.toHaveBeenCalled();
  });

  it('refetches before saying an expense is gone', async () => {
    const done = vi.fn();
    const view = mount(<ExpenseTable />);
    await screen.findByRole('table');
    let finish!: (data: ExpenseData[]) => void;
    actions.getExpenses.mockReturnValue(
      new Promise<ExpenseData[]>((resolve) => {
        finish = resolve;
      })
    );
    view.rerender(<ExpenseTable target="Fresh" onTargetDone={done} />);
    await waitFor(() => expect(actions.getExpenses).toHaveBeenCalledTimes(2));
    expect(notices.error).not.toHaveBeenCalled();
    await act(async () =>
      finish([record({ item: 'Fresh', date: '2026-12-01' }), ...rows])
    );
    await landed('Fresh');
    expect(notices.error).not.toHaveBeenCalled();

    view.rerender(<ExpenseTable target={null} onTargetDone={done} />);
    actions.getExpenses.mockResolvedValue(rows);
    view.rerender(<ExpenseTable target="Gone" onTargetDone={done} />);
    await waitFor(() =>
      expect(notices.error).toHaveBeenCalledExactlyOnceWith(
        'That expense no longer exists'
      )
    );
    expect(done).toHaveBeenCalledTimes(2);
  });
});

describe('Show in a real toast', { timeout: 30_000 }, () => {
  it('leaves focus on the row, not where it was before the toast', async () => {
    const real = await vi.importActual<typeof import('sonner')>('sonner');
    notices.success.mockImplementation(real.toast.success);
    mount(
      <>
        <real.Toaster />
        <ExpenseEntry add="manual" onAddChange={vi.fn()} />
      </>
    );
    const search = await screen.findByRole('textbox', {
      name: 'Search expenses',
    });
    fireEvent.change(search, { target: { value: 'Row3' } });
    const form = within(screen.getByRole('region', { name: 'Add expense' }));
    const amount = form.getByPlaceholderText('0.00');
    fireEvent.change(amount, { target: { value: '2' } });
    fireEvent.keyDown(amount, { key: 'Enter' });
    const show = await screen.findByRole('button', { name: 'Show' });
    act(() => search.focus());
    act(() => show.focus());
    // jsdom lets a focus() finish even when a blur handler moved focus during
    // it, unlike a browser, so the order of the calls is what tells.
    const focused: Element[] = [];
    const focus = HTMLElement.prototype.focus;
    const spy = vi
      .spyOn(HTMLElement.prototype, 'focus')
      .mockImplementation(function (this: HTMLElement, options) {
        focused.push(this);
        focus.call(this, options);
      });
    fireEvent.click(show);
    const id = actions.upsertExpense.mock.calls[0][0].id;
    await landed(id);
    // Past the toast's removal, when sonner would restore focus.
    await act(() => new Promise((resolve) => setTimeout(resolve, 600)));
    expect(row(id)).toHaveFocus();
    expect(focused).toContain(search);
    expect(focused.at(-1)).toBe(row(id));
    spy.mockRestore();
    real.toast.dismiss();
  });
});

describe('a save the filters hide', { timeout: 30_000 }, () => {
  function entry(add: ExpenseAddMode | null, onShow?: (id: string) => void) {
    return (
      <ExpenseEntry add={add} onAddChange={vi.fn()} onShowExpense={onShow} />
    );
  }
  async function quickAdd() {
    const form = within(screen.getByRole('region', { name: 'Add expense' }));
    fireEvent.change(form.getByPlaceholderText('e.g. Grab, NTUC'), {
      target: { value: 'Kopi' },
    });
    const amount = form.getByPlaceholderText('0.00');
    fireEvent.change(amount, { target: { value: '2' } });
    fireEvent.keyDown(amount, { key: 'Enter' });
    await waitFor(() => expect(notices.success).toHaveBeenCalled());
  }

  it('offers one toast whose Show reveals the quick-added row', async () => {
    mount(entry('manual'));
    const search = await screen.findByRole('textbox', {
      name: 'Search expenses',
    });
    await userEvent.type(search, 'Row3');
    await quickAdd();
    expect(notices.success).toHaveBeenCalledExactlyOnceWith(
      'Expense added, but the filters hide it',
      { action: expect.objectContaining({ label: 'Show' }) }
    );
    act(() => notices.success.mock.calls[0][1].action.onClick());
    const id = actions.upsertExpense.mock.calls[0][0].id;
    await landed(id);
    expect(search).toHaveValue('');
  });

  it('hands Show to the page when it owns the URL', async () => {
    const onShow = vi.fn();
    mount(entry('manual', onShow));
    await userEvent.type(
      await screen.findByRole('textbox', { name: 'Search expenses' }),
      'Row3'
    );
    await quickAdd();
    act(() => notices.success.mock.calls[0][1].action.onClick());
    expect(onShow).toHaveBeenCalledWith(
      actions.upsertExpense.mock.calls[0][0].id
    );
  });

  it('uses the latest page callback, not the one from when the save began', async () => {
    let finish!: () => void;
    actions.upsertExpense.mockReturnValue(
      new Promise<void>((resolve) => {
        finish = resolve;
      })
    );
    const first = vi.fn();
    const latest = vi.fn();
    const view = mount(<ExpenseTable onShow={first} />);
    await screen.findByRole('table');
    const search = screen.getByRole('textbox', { name: 'Search expenses' });
    const item = within(row('Row0')!).getByRole('textbox', {
      name: 'Edit item / brand',
    });
    fireEvent.change(search, { target: { value: 'Row0' } });
    fireEvent.change(item, { target: { value: 'Gone' } });
    fireEvent.keyDown(item, { key: 'Enter' });
    view.rerender(<ExpenseTable onShow={latest} />);
    await waitFor(() => expect(actions.upsertExpense).toHaveBeenCalled());
    await act(async () => finish());
    await waitFor(() => expect(notices.success).toHaveBeenCalled());
    act(() => notices.success.mock.calls[0][1].action.onClick());
    expect(latest).toHaveBeenCalledWith('Row0');
    expect(first).not.toHaveBeenCalled();
  });

  it('keeps the plain message when the row shows', async () => {
    mount(entry('manual'));
    await screen.findByRole('table');
    await quickAdd();
    expect(notices.success).toHaveBeenCalledExactlyOnceWith('Expense added');
  });

  it('puts failed values back only into an untouched form', async () => {
    let fail!: (error: Error) => void;
    actions.upsertExpense.mockImplementation(
      () =>
        new Promise((_, reject) => {
          fail = reject;
        })
    );
    mount(entry('manual'));
    await screen.findByRole('table');
    const form = within(screen.getByRole('region', { name: 'Add expense' }));
    const item = form.getByPlaceholderText('e.g. Grab, NTUC');
    const amount = form.getByPlaceholderText('0.00');
    const submit = async () => {
      // The reset leaves focus on Category, whose open list would take Enter.
      await userEvent.click(item);
      // Category closes its list a moment after losing focus.
      await act(() => new Promise((resolve) => setTimeout(resolve, 200)));
      fireEvent.change(item, { target: { value: 'Kopi' } });
      fireEvent.change(amount, { target: { value: '2' } });
      fireEvent.keyDown(amount, { key: 'Enter' });
      await waitFor(() => expect(item).toHaveValue(''));
      await waitFor(() => expect(actions.upsertExpense).toHaveBeenCalled());
    };
    await submit();
    await act(async () => fail(new Error('synthetic')));
    expect(item).toHaveValue('Kopi');
    expect(amount).toHaveValue(2);

    actions.upsertExpense.mockClear();
    await submit();
    fireEvent.change(item, { target: { value: 'Teh' } });
    await act(async () => fail(new Error('synthetic')));
    expect(item).toHaveValue('Teh');
    expect(amount).toHaveValue(null);
    expect(notices.error).toHaveBeenLastCalledWith(
      'Expense save unconfirmed — check the list before retrying'
    );
  });
});

describe(
  'a row leaving with its save still waiting',
  { timeout: 30_000 },
  () => {
    const editRow = async (id: string) => {
      await screen.findByRole('table');
      const item = within(row(id)!).getByRole('textbox', {
        name: 'Edit item / brand',
      });
      fireEvent.change(item, { target: { value: 'Edited' } });
      fireEvent.blur(item, { relatedTarget: null });
    };
    const settle = () =>
      act(() => new Promise((resolve) => setTimeout(resolve, 600)));

    it('saves it exactly once when a jump turns the page', async () => {
      const view = mount(<ExpenseTable />);
      await editRow('Row0');
      view.rerender(<ExpenseTable target="Row28" />);
      await landed('Row28');
      expect(row('Row0')).toBeNull();
      await settle();
      expect(actions.upsertExpense).toHaveBeenCalledOnce();
      expect(actions.upsertExpense.mock.calls[0][0]).toMatchObject({
        id: 'Row0',
        item: 'Edited',
      });
    });

    it('saves nothing when amounts were hidden, even if shown again', async () => {
      const view = mount(<ExpenseTable />);
      await editRow('Row0');
      fireEvent.click(screen.getByRole('button', { name: 'Hide amounts' }));
      fireEvent.click(screen.getByRole('button', { name: 'Show amounts' }));
      view.rerender(<p>gone</p>);
      await settle();
      expect(actions.upsertExpense).not.toHaveBeenCalled();
    });

    it('saves nothing when the unlocked tree goes, as on lock', async () => {
      actions.getExpenses.mockResolvedValue(rows);
      const view = render(
        <QueryClientProvider client={new QueryClient()}>
          <AmountVisibilityProvider>
            <ExpenseTable />
          </AmountVisibilityProvider>
        </QueryClientProvider>
      );
      await editRow('Row0');
      view.unmount();
      await settle();
      expect(actions.upsertExpense).not.toHaveBeenCalled();
    });

    it('does not bring back an expense removed elsewhere', async () => {
      const view = mount(<ExpenseTable />);
      await editRow('Row0');
      act(() => {
        view.client.setQueryData(['expenses'], rows.slice(1));
      });
      await waitFor(() => expect(row('Row0')).toBeNull());
      await settle();
      expect(actions.upsertExpense).not.toHaveBeenCalled();
    });
  }
);

describe('row delete', { timeout: 30_000 }, () => {
  const one = [record({ item: 'Kopi', amount: 2.5 })];
  it('asks first, names the expense, and keeps it on Cancel', async () => {
    mount(<ExpenseTable />, one);
    const bin = await screen.findByRole('button', { name: 'Delete expense' });
    await userEvent.click(bin);
    const dialog = screen.getByRole('dialog', { name: 'Delete expense?' });
    expect(dialog).toHaveTextContent('"Kopi" ($2.50) will be deleted.');
    expect(dialog).not.toHaveTextContent('split');
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Cancel' })
    );
    await waitFor(() => expect(bin).toHaveFocus());
    expect(actions.deleteExpense).not.toHaveBeenCalled();
    expect(actions.upsertExpense).not.toHaveBeenCalled();
  });

  it('mentions the split that goes with it', async () => {
    mount(<ExpenseTable />, [
      record({
        item: 'Dinner',
        splitType: 'shared',
        splits: [{ person: 'Robin', amount: 5, settled: false }],
      }),
    ]);
    await userEvent.click(
      await screen.findByRole('button', { name: 'Delete expense' })
    );
    expect(screen.getByRole('dialog')).toHaveTextContent('Its split goes too.');
  });

  it('drops an unsaved draft without asking', async () => {
    mount(<ExpenseTable />, one);
    await userEvent.click(
      await screen.findByRole('button', { name: 'Add row' })
    );
    await userEvent.click(screen.getByRole('button', { name: 'Cancel edit' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

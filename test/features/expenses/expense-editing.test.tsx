// @vitest-environment jsdom
import { EditableRow } from '@/features/expenses/components/editable-expense-row';
import { ExpenseChart } from '@/features/expenses/components/expense-chart-content';
import { ExpenseTypeSelect } from '@/features/expenses/components/expense-type-select';
import { SplitDialog } from '@/features/expenses/components/split-dialog';
import type { ExpenseData } from '@/features/expenses/types';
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
import { useState } from 'react';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from 'vitest';
const notices = vi.hoisted(() => ({ error: vi.fn() }));
vi.mock('sonner', () => ({ toast: notices }));
const row: ExpenseData = {
  id: 'e1',
  date: '2026-10-08',
  type: 'food_drink',
  item: 'Cafe',
  info: 'Lunch',
  amount: 90,
  splitType: 'self',
  splits: [],
};
beforeEach(() => {
  Object.defineProperty(HTMLElement.prototype, 'hasPointerCapture', {
    configurable: true,
    value: () => false,
  });
  Object.defineProperty(HTMLElement.prototype, 'releasePointerCapture', {
    configurable: true,
    value: () => undefined,
  });
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    configurable: true,
    value: () => undefined,
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('names inline expense amount without changing the saved payload', async () => {
  const save = vi.fn();
  render(
    <table>
      <tbody>
        <EditableRow
          row={row}
          isNew={false}
          peopleSuggestions={[]}
          onSave={save}
          onDelete={vi.fn()}
        />
      </tbody>
    </table>
  );
  const amount = screen.getByRole('spinbutton', { name: 'Amount (SGD)' });
  fireEvent.change(amount, { target: { value: '91.25' } });
  fireEvent.keyDown(amount, { key: 'Enter' });
  expect(save).toHaveBeenCalledWith({ ...row, amount: 91.25 });
});

it('forwards only an optional category input ID while preserving its input ref and default', () => {
  const ref = { current: null as HTMLInputElement | null };
  const change = vi.fn();
  const view = render(
    <ExpenseTypeSelect
      value="food_drink"
      onChange={change}
      inputRef={ref}
      inputId="synthetic-category"
    />
  );
  expect(screen.getByPlaceholderText('Category')).toHaveAttribute(
    'id',
    'synthetic-category'
  );
  expect(ref.current).toBe(screen.getByPlaceholderText('Category'));
  view.rerender(
    <ExpenseTypeSelect value="food_drink" onChange={change} inputRef={ref} />
  );
  expect(screen.getByPlaceholderText('Category')).not.toHaveAttribute('id');
  expect(ref.current).toBeEnabled();
  expect(change).not.toHaveBeenCalled();
});

it('calculates shared versus fully fronted amounts, manual edits, settlement, removal and confirmation', async () => {
  const confirm = vi.fn();
  const close = vi.fn();
  render(
    <SplitDialog
      open
      onOpenChange={close}
      totalAmount={90}
      initialSplits={[]}
      peopleSuggestions={['Alex', 'Blair']}
      onConfirm={confirm}
    />
  );
  const input = screen.getByPlaceholderText("Add person's name...");
  await userEvent.type(input, 'Al');
  await userEvent.click(screen.getByRole('button', { name: 'Alex' }));
  expect(screen.getByRole('spinbutton')).toHaveValue(45);
  await userEvent.type(input, 'Blair{Enter}');
  expect(
    screen.getAllByRole('spinbutton').map((e) => (e as HTMLInputElement).value)
  ).toEqual(['30', '30']);
  await userEvent.click(screen.getByRole('button', { name: 'Paid for' }));
  expect(
    screen.getAllByRole('spinbutton').map((e) => (e as HTMLInputElement).value)
  ).toEqual(['45', '45']);
  await userEvent.click(screen.getByRole('button', { name: 'Splitting with' }));
  fireEvent.change(screen.getAllByRole('spinbutton')[0], {
    target: { value: '25' },
  });
  await userEvent.click(screen.getAllByRole('checkbox')[0]);
  await userEvent.click(screen.getByRole('button', { name: 'Split evenly' }));
  await userEvent.click(screen.getByLabelText('Remove Blair'));
  expect(screen.getByRole('spinbutton')).toHaveValue(45);
  await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));
  expect(confirm).toHaveBeenCalledWith([
    { person: 'Alex', amount: 45, settled: true },
  ]);
  expect(close).toHaveBeenCalledWith(false);
});
it('reopens split editor with new rows and cannot add duplicate names', async () => {
  const props = {
    onOpenChange: vi.fn(),
    totalAmount: 10,
    peopleSuggestions: [],
    onConfirm: vi.fn(),
  };
  const view = render(
    <SplitDialog
      {...props}
      open
      initialSplits={[{ person: 'Alex', amount: 5, settled: false }]}
    />
  );
  await userEvent.type(
    screen.getByPlaceholderText("Add person's name..."),
    'Alex{Enter}'
  );
  expect(screen.getAllByRole('spinbutton')).toHaveLength(1);
  await userEvent.click(screen.getByLabelText('Remove Alex'));
  expect(screen.getByText(/Add people above/)).toBeInTheDocument();
  view.rerender(<SplitDialog {...props} open={false} initialSplits={[]} />);
  view.rerender(
    <SplitDialog
      {...props}
      open
      initialSplits={[{ person: 'Blair', amount: 10, settled: true }]}
    />
  );
  expect(screen.getByText('Blair')).toBeInTheDocument();
  expect(screen.queryByText('Alex')).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(props.onConfirm).not.toHaveBeenCalled();
});

function editable(isNew = false, initial = row) {
  const save = vi.fn();
  const remove = vi.fn();
  const cancel = vi.fn();
  const view = render(
    <table>
      <tbody>
        <EditableRow
          row={initial}
          isNew={isNew}
          peopleSuggestions={['Alex']}
          onSave={save}
          onDelete={remove}
          onCancel={cancel}
        />
      </tbody>
    </table>
  );
  return { save, remove, cancel, view };
}
describe('expense inline row behavioral commits', () => {
  it('switches shared expenses to self by removing owed shares before saving', async () => {
    const { save } = editable(false, {
      ...row,
      splitType: 'shared',
      splits: [{ person: 'Alex', amount: 45, settled: false }],
    });
    await userEvent.click(screen.getByRole('combobox', { name: 'Split' }));
    await userEvent.click(screen.getByRole('option', { name: 'Self' }));
    fireEvent.keyDown(screen.getByRole('spinbutton'), { key: 'Enter' });
    expect(save).toHaveBeenCalledWith({
      ...row,
      splitType: 'self',
      splits: [],
    });
  });
  it('creates shared new rows with generated identity and confirms new split without premature persistence', async () => {
    const { save } = editable(true, { ...row, id: '' });
    await userEvent.click(screen.getByRole('combobox', { name: 'Split' }));
    await userEvent.click(screen.getByRole('option', { name: 'Shared' }));
    await userEvent.type(
      screen.getByPlaceholderText("Add person's name..."),
      'Alex{Enter}'
    );
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(save).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByRole('spinbutton'), { key: 'Enter' });
    expect(save.mock.calls[0][0]).toMatchObject({
      splitType: 'shared',
      splits: [{ person: 'Alex', amount: 45, settled: false }],
    });
    expect(save.mock.calls[0][0].id).toBeTruthy();
  });
  it('preserves an overallocated draft on Enter and blur until the bill is corrected', () => {
    vi.useFakeTimers();
    const { save } = editable(false, {
      ...row,
      splitType: 'shared',
      splits: [{ person: 'Alex', amount: 45, settled: false }],
    });
    fireEvent.change(screen.getByRole('spinbutton'), {
      target: { value: '40' },
    });
    fireEvent.keyDown(screen.getByRole('spinbutton'), { key: 'Enter' });
    expect(save).not.toHaveBeenCalled();
    expect(notices.error).toHaveBeenCalledWith(
      expect.stringMatching(/Shares exceed/)
    );
    fireEvent.blur(screen.getByRole('spinbutton'), { relatedTarget: null });
    vi.advanceTimersByTime(400);
    expect(save).not.toHaveBeenCalled();
    expect(screen.getByRole('spinbutton')).toHaveValue(40);
    fireEvent.change(screen.getByRole('spinbutton'), {
      target: { value: '50' },
    });
    fireEvent.keyDown(screen.getByRole('spinbutton'), { key: 'Enter' });
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ amount: 50 }));
  });
  it('commits edited item, info and amount on Enter with correct id', async () => {
    const { save } = editable();
    await userEvent.clear(screen.getByPlaceholderText('Brand'));
    await userEvent.type(screen.getByPlaceholderText('Brand'), 'Dinner');
    await userEvent.clear(screen.getByPlaceholderText('Description'));
    await userEvent.type(screen.getByPlaceholderText('Description'), 'Meal');
    fireEvent.change(screen.getByRole('spinbutton'), {
      target: { value: '120' },
    });
    fireEvent.keyDown(screen.getByRole('spinbutton'), { key: 'Enter' });
    expect(save).toHaveBeenCalledWith({
      ...row,
      item: 'Dinner',
      info: 'Meal',
      amount: 120,
    });
  });
  it('rejects missing amount, cancels invalid new blur and Escape', () => {
    const { save, cancel } = editable(true, { ...row, id: '', amount: 0 });
    fireEvent.keyDown(screen.getByPlaceholderText('Brand'), { key: 'Enter' });
    expect(save).not.toHaveBeenCalled();
    expect(notices.error).toHaveBeenCalledWith('Enter an amount above 0');
    fireEvent.blur(screen.getByPlaceholderText('Brand'), {
      relatedTarget: null,
    });
    expect(cancel).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(screen.getByPlaceholderText('Brand'), { key: 'Escape' });
    expect(cancel).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByLabelText('Cancel edit'));
    expect(cancel).toHaveBeenCalledTimes(3);
  });
  it('debounces external blur, preserves internal focus and delete suppresses pending save', () => {
    vi.useFakeTimers();
    const { save, remove } = editable();
    fireEvent.blur(screen.getByPlaceholderText('Brand'), {
      relatedTarget: screen.getByPlaceholderText('Description'),
    });
    vi.advanceTimersByTime(400);
    expect(save).not.toHaveBeenCalled();
    fireEvent.change(screen.getByPlaceholderText('Brand'), {
      target: { value: 'Kopi' },
    });
    fireEvent.blur(screen.getByPlaceholderText('Brand'), {
      relatedTarget: null,
    });
    vi.advanceTimersByTime(399);
    expect(save).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(save).toHaveBeenCalledWith({ ...row, item: 'Kopi' });
    save.mockClear();
    fireEvent.change(screen.getByPlaceholderText('Brand'), {
      target: { value: 'Teh' },
    });
    fireEvent.blur(screen.getByPlaceholderText('Brand'), {
      relatedTarget: null,
    });
    fireEvent.mouseDown(screen.getByLabelText('Delete expense'));
    fireEvent.click(screen.getByLabelText('Delete expense'));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    vi.advanceTimersByTime(500);
    expect(remove).toHaveBeenCalledWith('e1');
    expect(save).not.toHaveBeenCalled();
  });
  it('updates date via real calendar and confirms shared split without an extra blur save', async () => {
    const { save } = editable(false, {
      ...row,
      splitType: 'shared',
      splits: [{ person: 'Alex', amount: 45, settled: false }],
    });
    await userEvent.click(screen.getByRole('button', { name: '08 Oct 2026' }));
    await userEvent.click(screen.getByRole('button', { name: 'Today' }));
    await userEvent.click(screen.getByRole('button', { name: 'Alex' }));
    await userEvent.click(screen.getByRole('button', { name: 'Paid for' }));
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(save.mock.calls.at(-1)?.[0].splits).toEqual([
      { person: 'Alex', amount: 90, settled: false },
    ]);
  });
});

it('category keyboard filtering selects matched types and unmatched queries never alter stored category', async () => {
  const change = vi.fn();
  const submit = vi.fn();
  render(
    <ExpenseTypeSelect value="food_drink" onChange={change} onSubmit={submit} />
  );
  const input = screen.getByPlaceholderText('Category');
  await userEvent.click(input);
  await userEvent.clear(input);
  await userEvent.type(input, 'shop{ArrowDown}{ArrowUp}{Enter}');
  expect(change).toHaveBeenCalledWith('shopping');
  await userEvent.clear(input);
  await userEvent.type(input, 'not-a-category');
  expect(screen.getByText('No match')).toBeInTheDocument();
  fireEvent.keyDown(input, { key: 'Escape' });
  expect(screen.queryByText('No match')).not.toBeInTheDocument();
  await userEvent.click(input);
  await userEvent.clear(input);
  await userEvent.type(input, 'trans{Tab}');
  expect(change).toHaveBeenCalledWith('transport');
});

it('chart totals exclude old months and use personal shares while all-time average includes old expenses', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-10-08T12:00:00Z'));
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(0, 0, 800, 350)
  );
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private callback: ResizeObserverCallback) {}
      observe(target: Element) {
        this.callback(
          [
            {
              target,
              contentRect: new DOMRect(0, 0, 800, 350),
            } as ResizeObserverEntry,
          ],
          this as unknown as ResizeObserver
        );
      }
      unobserve() {}
      disconnect() {}
    }
  );
  const queryClient = new QueryClient({
    defaultOptions: { queries: { enabled: false, retry: false } },
  });
  const view = render(<ExpenseChart expenses={[]} />, {
    wrapper: ({ children }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  });
  expect(
    screen.getByText(/No expenses yet\. Use Add expense to enter one or import/)
  ).toBeInTheDocument();
  view.rerender(
    <ExpenseChart
      expenses={[
        row,
        {
          ...row,
          id: 'e2',
          date: '2026-09-01',
          amount: 100,
          type: 'shopping',
          splitType: 'shared',
          splits: [{ person: 'Alex', amount: 40, settled: false }],
        },
        { ...row, id: 'old', date: '2024-01-01', amount: 150 },
      ]}
    />
  );
  expect(screen.getByText('$150')).toBeInTheDocument();
  expect(screen.getByText('All-time avg $100 / mo')).toBeInTheDocument();
  expect(screen.getByText('Monthly Expenses')).toBeInTheDocument();
  await act(async () => {
    await import('recharts');
  });
  expect(await screen.findByText('Food & Drink')).toBeInTheDocument();
  expect(await screen.findByText('Shopping')).toBeInTheDocument();
  view.rerender(<ExpenseChart expenses={[{ ...row, amount: -1 }]} />);
  expect(
    screen.getByText(/Spending totals are unavailable/)
  ).toBeInTheDocument();
  expect(screen.queryByText('$150')).not.toBeInTheDocument();
});

describe('kind selector', () => {
  it('forces self split and disables shared for non-expense kinds', async () => {
    const save = vi.fn();
    render(
      <table>
        <tbody>
          <EditableRow
            row={{
              ...row,
              splitType: 'shared',
              splits: [{ person: 'Sam', amount: 45, settled: false }],
            }}
            isNew={false}
            peopleSuggestions={[]}
            onSave={save}
            onDelete={vi.fn()}
          />
        </tbody>
      </table>
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole('combobox', { name: 'Kind' }));
    await user.click(screen.getByRole('option', { name: 'Transfer' }));
    expect(screen.getByText('Not counted as spending')).toBeInTheDocument();
    fireEvent.keyDown(
      screen.getByRole('spinbutton', { name: 'Amount (SGD)' }),
      { key: 'Enter' }
    );
    expect(save).toHaveBeenCalledWith({
      ...row,
      kind: 'transfer',
      splitType: 'self',
      splits: [],
    });
    await user.click(screen.getByRole('combobox', { name: 'Split' }));
    expect(screen.getByRole('option', { name: 'Shared' })).toHaveAttribute(
      'aria-disabled',
      'true'
    );
  });
});

describe('kind selector round trips', () => {
  const renderRow = (
    props: Partial<React.ComponentProps<typeof EditableRow>> = {}
  ) => {
    const save = vi.fn();
    render(
      <table>
        <tbody>
          <EditableRow
            row={row}
            isNew={false}
            peopleSuggestions={[]}
            onSave={save}
            onDelete={vi.fn()}
            {...props}
          />
        </tbody>
      </table>
    );
    return save;
  };
  const pick = async (name: string) => {
    const user = userEvent.setup();
    await user.click(screen.getByRole('combobox', { name: 'Kind' }));
    await user.click(screen.getByRole('option', { name }));
  };
  const commit = () =>
    fireEvent.keyDown(
      screen.getByRole('spinbutton', { name: 'Amount (SGD)' }),
      { key: 'Enter' }
    );

  const renderWithOutside = () => {
    const save = renderRow();
    const outside = document.createElement('button');
    outside.textContent = 'Outside';
    document.body.append(outside);
    onTestFinished(() => outside.remove());
    return { save, outside };
  };
  const pastBlurSave = () =>
    act(() => new Promise<void>((resolve) => setTimeout(resolve, 500)));

  it('holds the blur save while Kind is open, then saves the new value on leaving', async () => {
    const { save, outside } = renderWithOutside();
    const user = userEvent.setup();
    await user.click(screen.getByRole('combobox', { name: 'Kind' }));
    await pastBlurSave();
    expect(save).not.toHaveBeenCalled();
    await user.click(screen.getByRole('option', { name: 'Transfer' }));
    await pastBlurSave();
    act(() => outside.focus());
    await pastBlurSave();
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]?.[0].kind).toBe('transfer');
  });

  it('still saves when focus leaves from the open category list', async () => {
    const { save, outside } = renderWithOutside();
    fireEvent.change(screen.getByPlaceholderText('Brand'), {
      target: { value: 'Kopi' },
    });
    act(() => screen.getByPlaceholderText('Category').focus());
    act(() => outside.focus());
    await pastBlurSave();
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('clears kind when a transfer is switched back to expense', async () => {
    const save = renderRow({ row: { ...row, kind: 'transfer' } });
    await pick('Expense');
    commit();
    expect(save).toHaveBeenCalled();
    expect(save.mock.calls.at(-1)?.[0].kind).toBeUndefined();
    expect(screen.queryByText('Not counted as spending')).toBeNull();
  });

  it('states the refund effect on the category', async () => {
    renderRow();
    await pick('Refund');
    expect(
      screen.getByText('Refund: subtracts from Food & Drink')
    ).toBeInTheDocument();
  });

  it('keeps split, Reuse and Delete together in one actions cell with accessible names', () => {
    renderRow({ onReuse: vi.fn() });
    const cell = screen.getByRole('combobox', { name: 'Split' }).closest('td');
    expect(cell).not.toBeNull();
    const scoped = within(cell as HTMLElement);
    expect(scoped.getByRole('button', { name: 'Reuse' })).toBeInTheDocument();
    expect(
      scoped.getByRole('button', { name: 'Delete expense' })
    ).toBeInTheDocument();
  });

  it('presses Delete, the split people and Cancel with Enter, not saving the row', async () => {
    const save = vi.fn();
    const remove = vi.fn();
    const cancel = vi.fn();
    const mount = (isNew: boolean) =>
      render(
        <table>
          <tbody>
            <EditableRow
              row={{
                ...row,
                splitType: 'shared',
                splits: [{ person: 'Alex', amount: 5, settled: false }],
              }}
              isNew={isNew}
              peopleSuggestions={[]}
              onSave={save}
              onDelete={remove}
              onCancel={cancel}
            />
          </tbody>
        </table>
      );
    const press = async (name: string) => {
      screen.getByRole('button', { name }).focus();
      await userEvent.keyboard('{Enter}');
    };

    const saved = mount(false);
    await press('Delete expense');
    await press('Delete');
    expect(remove).toHaveBeenCalledWith(row.id);
    await press('Alex');
    expect(
      screen.getByRole('dialog', { name: 'Split Expense' })
    ).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Alex' })).toHaveFocus()
    );
    saved.unmount();

    mount(true);
    await press('Cancel edit');
    expect(cancel).toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  it('fills the middle actions slot with Reuse, Who? or a spacer', () => {
    const slotOf = (cell: HTMLElement) =>
      within(cell)
        .getByRole('button', { name: 'Delete expense' })
        .closest('[data-slot="delete-action"]')!
        .previousElementSibling as HTMLElement;
    const cellOf = () =>
      screen
        .getByRole('combobox', { name: 'Split' })
        .closest('td') as HTMLElement;

    const saved = render(
      <table>
        <tbody>
          <EditableRow
            row={row}
            isNew={false}
            peopleSuggestions={[]}
            onSave={vi.fn()}
            onDelete={vi.fn()}
            onReuse={vi.fn()}
          />
        </tbody>
      </table>
    );
    expect(
      within(slotOf(cellOf())).getByRole('button', { name: 'Reuse' })
    ).toBeInTheDocument();
    saved.unmount();

    const shared = render(
      <table>
        <tbody>
          <EditableRow
            row={{
              ...row,
              splitType: 'shared',
              splits: [{ person: 'Alex', amount: 5, settled: false }],
            }}
            isNew={false}
            peopleSuggestions={[]}
            onSave={vi.fn()}
            onDelete={vi.fn()}
            onReuse={vi.fn()}
          />
        </tbody>
      </table>
    );
    const sharedSlot = slotOf(cellOf());
    expect(
      within(sharedSlot).queryByRole('button', { name: 'Reuse' })
    ).toBeNull();
    expect(within(sharedSlot).getAllByRole('button')).toHaveLength(1);
    expect(sharedSlot.querySelector('span[aria-hidden]')).toBeNull();
    shared.unmount();

    editable(true);
    const spacerSlot = screen.getByRole('button', { name: 'Cancel edit' })
      .previousElementSibling as HTMLElement;
    expect(spacerSlot.querySelector('span[aria-hidden]')).not.toBeNull();
    expect(within(spacerSlot).queryAllByRole('button')).toHaveLength(0);
  });

  it('disables Reuse once only the kind has been edited', async () => {
    renderRow({ onReuse: vi.fn() });
    const reuse = screen.getByRole('button', { name: 'Reuse' });
    expect(reuse).toBeEnabled();
    await pick('Transfer');
    expect(reuse).toBeDisabled();
  });
});

it('marks only captured rows with a line and hidden text, and keeps the marker on save', () => {
  const save = vi.fn();
  const capture = {
    v: 1 as const,
    card: 'DBS Altitude',
    at: '2026-10-08T12:00:00Z',
    sgd: true,
  };
  const renderRow = (data: ExpenseData) =>
    render(
      <table>
        <tbody>
          <EditableRow
            row={data}
            isNew={false}
            peopleSuggestions={[]}
            onSave={save}
            onDelete={vi.fn()}
          />
        </tbody>
      </table>
    );
  const line = 'shadow-[inset_3px_0_0_var(--brand)]';
  // The row carries the line as a card, its first cell from `md` up.
  const marks = () => {
    const tr = screen.getByRole('row');
    return [
      tr.classList.contains(`max-md:${line}`),
      tr.querySelector('td')!.classList.contains(`md:${line}`),
    ];
  };
  const plain = renderRow(row);
  expect(marks()).toEqual([false, false]);
  expect(screen.queryByText('Captured from Apple Pay')).not.toBeInTheDocument();
  expect(screen.queryByTitle('Captured from Apple Pay')).toBeNull();
  plain.unmount();
  renderRow({ ...row, capture });
  expect(marks()).toEqual([true, true]);
  const firstCell = screen.getByRole('row').querySelector('td');
  expect(screen.getByText('Captured from Apple Pay')).toHaveClass('sr-only');
  expect(screen.getByText('Captured from Apple Pay').closest('td')).toBe(
    firstCell
  );
  expect(screen.getByTitle('Captured from Apple Pay')).toBe(firstCell);
  expect(
    screen.queryByRole('img', { name: 'Captured from Apple Pay' })
  ).toBeNull();
  const amount = screen.getByRole('spinbutton', { name: 'Amount (SGD)' });
  fireEvent.change(amount, { target: { value: '91' } });
  fireEvent.keyDown(amount, { key: 'Enter' });
  expect(save).toHaveBeenCalledWith({ ...row, amount: 91, capture });
});

it('moves focus to the table when a deleted row takes its bin', async () => {
  function Rows() {
    const [present, setPresent] = useState(true);
    return (
      <div data-slot="table-frame">
        <table>
          <tbody>
            {present && (
              <EditableRow
                row={row}
                isNew={false}
                peopleSuggestions={[]}
                onSave={vi.fn()}
                onDelete={() => setPresent(false)}
              />
            )}
          </tbody>
        </table>
      </div>
    );
  }
  const { container } = render(<Rows />);
  const bin = screen.getByRole('button', { name: 'Delete expense' });
  bin.focus();
  fireEvent.click(bin);
  fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
  await waitFor(() =>
    expect(document.activeElement).toBe(container.firstChild)
  );
});

describe('leaving a row', () => {
  const shared: ExpenseData = {
    ...row,
    splitType: 'shared',
    splits: [{ person: 'Alex', amount: 5, settled: false }],
  };

  function mountRow({
    initial = shared,
    isNew = false,
    save = vi.fn<(data: ExpenseData) => unknown>(),
  }: {
    initial?: ExpenseData;
    isNew?: boolean;
    save?: ReturnType<typeof vi.fn<(data: ExpenseData) => unknown>>;
  } = {}) {
    const cancel = vi.fn();
    render(
      <>
        <table>
          <tbody>
            <EditableRow
              row={initial}
              isNew={isNew}
              peopleSuggestions={[]}
              onSave={save}
              onDelete={vi.fn()}
              onCancel={cancel}
            />
          </tbody>
        </table>
        <button>Outside</button>
      </>
    );
    return { save, cancel };
  }
  const item = () => screen.getByDisplayValue('Cafe');
  /** Waits out the row's delayed save. */
  const leave = async () => {
    await act(async () => {
      screen.getByRole('button', { name: 'Outside' }).focus();
      await new Promise((resolve) => setTimeout(resolve, 500));
    });
  };
  const closeSplit = async (action: 'Confirm' | 'Cancel' | 'Close') => {
    const people = screen.getByRole('button', { name: /Alex|Add/ });
    await userEvent.click(people);
    await userEvent.click(screen.getByRole('button', { name: action }));
    await waitFor(() => expect(document.activeElement).toBe(people));
  };

  it('does not save again after the split is confirmed', async () => {
    const { save } = mountRow();
    await closeSplit('Confirm');
    await leave();
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('does not write an unchanged row after the split is cancelled', async () => {
    const { save, cancel } = mountRow();
    await closeSplit('Cancel');
    await leave();
    expect(save).not.toHaveBeenCalled();
    expect(cancel).not.toHaveBeenCalled();
  });

  it('saves a real edit once', async () => {
    const { save } = mountRow();
    await userEvent.type(item(), ' two');
    await leave();
    screen.getByDisplayValue('Cafe two').focus();
    await leave();
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('does not submit again while a save is in flight', async () => {
    const { save } = mountRow({
      save: vi.fn(() => new Promise<void>(() => {})),
    });
    await userEvent.type(item(), ' two{Enter}');
    await leave();
    expect(save).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['reports failure', () => Promise.resolve(false)],
    ['rejects', () => Promise.reject(new Error('offline'))],
  ])('retries on leaving when the save %s', async (_, fail) => {
    const { save } = mountRow({ save: vi.fn().mockImplementationOnce(fail) });
    await userEvent.type(item(), ' two');
    await leave();
    screen.getByDisplayValue('Cafe two').focus();
    await leave();
    expect(save).toHaveBeenCalledTimes(2);
  });

  it.each(['Cancel', 'Close'] as const)(
    'keeps a new blank row left straight after %s in the split',
    async (action) => {
      const { save, cancel } = mountRow({
        isNew: true,
        initial: { ...shared, amount: 0, splits: [] },
      });
      await closeSplit(action);
      await leave();
      expect(cancel).not.toHaveBeenCalled();
      expect(save).not.toHaveBeenCalled();
      // Back in a field, leaving discards it as usual.
      await userEvent.click(item());
      await leave();
      expect(cancel).toHaveBeenCalledTimes(1);
    }
  );
});

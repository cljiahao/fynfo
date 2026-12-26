// @vitest-environment jsdom
import type { ExpenseData } from '@/features/expenses';
import type { ImportedExpenseInput } from '@/features/expenses/lib/import-expense';
import { StatementReview } from '@/features/import-review';
import {
  AmountVisibilityProvider,
  AmountVisibilityToggle,
} from '@/features/privacy';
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
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { selectValue } from './select-helpers';

const mocks = vi.hoisted(() => ({
  extract: vi.fn(),
  read: vi.fn(),
  insert: vi.fn(),
}));
vi.mock('@/features/import-review/lib/local-pdf', () => ({
  openLocalStatementPdf: async () => ({
    pageCount: 1,
    extract: mocks.extract,
    render: async () => {},
    destroy: () => {},
  }),
}));
vi.mock('@/features/merchant-rules/actions/rulebook-actions', () => ({
  getMerchantRulebook: async () => null,
  saveMerchantRulebook: vi.fn(),
}));
// Small limits keep the paging and batch cases to a handful of cards.
vi.mock('@/features/import-review/constants', async (original) => ({
  ...(await original<typeof import('@/features/import-review/constants')>()),
  STATEMENT_ROWS_PER_PAGE: 3,
}));
vi.mock('@/features/expenses', async () => ({
  ...(await import('@/features/expenses/lib/import-expense')),
  ...(await import('@/features/expenses/lib/split-amounts')),
  ...(await import('@/features/expenses/constants')),
  ...(await import('@/features/expenses/components/split-dialog')),
  IMPORT_SAVE_LIMIT: 6,
  useDistinctPeople: () => ({ data: [] }),
  cardLabelsForBank: () => [],
  resolveCardLabel: () => null,
  getExpensesInRange: mocks.read,
  insertImportedExpenses: async (inputs: ImportedExpenseInput[]) =>
    mocks.insert(inputs),
}));

function statement(...rows: string[]) {
  return [
    'DBS TEST CARDS',
    'DATE DESCRIPTION AMOUNT (S$)',
    'NEW TRANSACTIONS TEST USER',
    ...rows,
  ].map((text, index) => ({ page: 1, line: index + 1, text }));
}
function expense(
  item: string,
  type: ExpenseData['type'],
  day = '2026-06-01',
  amount = 40
): ExpenseData {
  return {
    id: `${item}-${type}-${day}`,
    date: `${day}T04:00:00.000Z`,
    type,
    item,
    info: '',
    amount,
    splitType: 'self',
    splits: [],
  };
}

beforeEach(() => {
  mocks.extract
    .mockReset()
    .mockResolvedValue(
      statement(
        '20 DEC KNOWN MARKET 12.50',
        '21 DEC NEW CAFE 7.00',
        '22 DEC NEW CAFE 3.00'
      )
    );
  mocks.read
    .mockReset()
    .mockResolvedValue([expense('Known Market', 'food_drink')]);
  mocks.insert
    .mockReset()
    .mockImplementation((inputs: ImportedExpenseInput[]) =>
      inputs.map(({ id }) => ({ id, status: 'confirmed' }))
    );
});
afterEach(cleanup);

async function open() {
  render(
    <AmountVisibilityProvider>
      <AmountVisibilityToggle />
      <StatementReview />
    </AmountVisibilityProvider>
  );
  fireEvent.click(screen.getByRole('button', { name: 'Review bank PDF' }));
  fireEvent.change(screen.getByLabelText('Period start'), {
    target: { value: '2026-12-01' },
  });
  fireEvent.change(screen.getByLabelText('Period end'), {
    target: { value: '2026-12-31' },
  });
  const file = new File(['synthetic'], 'invented.pdf', {
    type: 'application/pdf',
  });
  Object.defineProperty(file, 'arrayBuffer', {
    value: async () => new ArrayBuffer(4),
  });
  fireEvent.change(screen.getByLabelText('Bank statement PDF'), {
    target: { files: [file] },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Extract for review' }));
  await screen.findByText('Detected: DBS');
  await waitFor(() =>
    expect(
      screen.queryByText(/Checking against your saved expenses/)
    ).not.toBeInTheDocument()
  );
}
const ready = () => screen.getByRole('button', { name: /^Ready \(/ });
const category = (merchant: string) =>
  screen.getByLabelText(`Category for ${merchant}`);
const amounts = () =>
  screen
    .queryAllByLabelText('SGD billed amount')
    .map((input) => (input as HTMLInputElement).value);

it('opens on the lines that need him, with the rest ticked and collapsed', async () => {
  await open();
  expect(screen.getByLabelText('Show transactions')).toHaveTextContent(
    'Needs you (2)'
  );
  const group = screen.getByRole('group', { name: 'NEW CAFE' });
  expect(within(group).getByText('SGD 10.00')).toBeVisible();
  expect(category('NEW CAFE')).toHaveTextContent('Choose category');
  expect(ready()).toHaveTextContent('Ready (1 · SGD 12.50)');
  expect(ready()).toHaveAttribute('aria-expanded', 'false');
  expect(amounts()).toEqual([]);
  expect(
    screen.getByText('This statement has no total to check')
  ).toBeVisible();
  expect(
    screen.getByText('2 lines still need you and will not be imported')
  ).toBeVisible();
  expect(screen.getByRole('button', { name: 'Save 1 expense' })).toBeEnabled();
  expect(
    screen.queryByRole('listitem', { name: /Check/ })
  ).not.toBeInTheDocument();
  fireEvent.click(ready());
  expect(amounts()).toEqual(['12.50']);
});

it('applies one choice to a merchant, moves on and saves in one press', async () => {
  await open();
  await selectValue(category('NEW CAFE'), 'shopping');
  expect(screen.getByText('Nothing needs a look')).toBeVisible();
  expect(ready()).toHaveTextContent('Ready (3 · SGD 22.50)');
  await waitFor(() => expect(ready()).toHaveFocus());
  expect(
    screen.getByText(/Shopping set for 2 lines, now ready\./)
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Save 3 expenses' }));
  await screen.findByText('3 expenses saved');
  expect(
    mocks.insert.mock.calls[0][0].map(
      (input: ImportedExpenseInput) => input.type
    )
  ).toEqual(['food_drink', 'shopping', 'shopping']);
  expect(screen.queryByText(/still need/)).not.toBeInTheDocument();
});

it('offers the most frequent past category, accepted with one press', async () => {
  mocks.read.mockResolvedValue([
    expense('Known Market', 'food_drink'),
    expense('New Cafe', 'shopping', '2026-05-01'),
    expense('New Cafe', 'shopping', '2026-04-01'),
    expense('New Cafe', 'food_drink', '2026-03-01'),
  ]);
  await open();
  expect(category('NEW CAFE')).toHaveTextContent('Choose category');
  await userEvent.click(screen.getByRole('button', { name: 'Use Shopping' }));
  expect(ready()).toHaveTextContent('Ready (3 ·');
});

it('lets one line of a group differ and keeps the card while he is in it', async () => {
  await open();
  await userEvent.click(screen.getByRole('button', { name: '2 lines' }));
  const [first] = screen.getAllByLabelText('Category');
  await selectValue(first, 'entertainment');
  // Focus is still in the line's card, so it has not moved.
  expect(screen.getAllByLabelText('SGD billed amount')).toHaveLength(2);
  expect(ready()).toHaveTextContent('Ready (1 ·');
  await userEvent.click(screen.getByLabelText('Show transactions'));
  await userEvent.keyboard('{Escape}');
  await waitFor(() => expect(ready()).toHaveTextContent('Ready (2 ·'));
  expect(screen.getByRole('button', { name: '1 line' })).toBeVisible();
});

it('does not move a ready line while he types in it', async () => {
  await open();
  fireEvent.click(ready());
  const item = screen.getByLabelText('Item / Brand');
  await userEvent.clear(item);
  await userEvent.type(item, 'Somewhere else');
  expect(item).toHaveFocus();
  expect(item).toHaveValue('Somewhere else');
});

it('moves a line he ticked by hand only after focus leaves it', async () => {
  mocks.extract.mockResolvedValue(
    statement('20 DEC TWIN SHOP 5.00', '20 DEC TWIN SHOP 5.00')
  );
  await open();
  const box = () =>
    screen.getAllByRole('checkbox', { name: /Select expense/ })[0];
  expect(screen.getAllByText('Possible duplicate')).toHaveLength(2);
  await userEvent.click(box());
  expect(screen.getAllByText('Possible duplicate')).toHaveLength(2);
  expect(
    screen.queryByRole('button', { name: /^Ready \(/ })
  ).not.toBeInTheDocument();
  await userEvent.click(screen.getByLabelText('Show transactions'));
  await userEvent.keyboard('{Escape}');
  await waitFor(() => expect(ready()).toHaveTextContent('Ready (1 ·'));
});

it('says nothing needs a look and leaves Save', async () => {
  mocks.extract.mockResolvedValue(statement('20 DEC KNOWN MARKET 12.50'));
  await open();
  expect(screen.getByText('Nothing needs a look')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Save 1 expense' })).toBeEnabled();
  expect(screen.queryByText(/still need/)).not.toBeInTheDocument();
});

it('repeats what was left out on the Done screen and leads back to it', async () => {
  await open();
  fireEvent.click(screen.getByRole('button', { name: 'Save 1 expense' }));
  expect(
    await screen.findByText('2 lines still need you and were not imported.')
  ).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Back to those lines' }));
  expect(screen.getByRole('group', { name: 'NEW CAFE' })).toBeVisible();
});

it('counts groups and single cards together across pages', async () => {
  mocks.extract.mockResolvedValue(
    statement(
      '20 DEC ALPHA 1.00',
      '20 DEC ALPHA 2.00',
      '20 DEC BRAVO 3.00',
      '20 DEC CHARLIE 4.00',
      '20 DEC DELTA 5.00'
    )
  );
  await open();
  expect(screen.getAllByLabelText(/^Category for/)).toHaveLength(3);
  expect(screen.getByText('Cards 1–3 of 4')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Next rows' }));
  expect(category('DELTA')).toBeVisible();
  await waitFor(() => expect(category('DELTA')).toHaveFocus());
});

it('says how many ready lines did not fit in the batch', async () => {
  mocks.extract.mockResolvedValue(
    statement(
      ...Array.from(
        { length: 8 },
        (_, index) => `20 DEC KNOWN MARKET ${index + 1}.00`
      )
    )
  );
  await open();
  expect(screen.getByRole('button', { name: 'Save 6 expenses' })).toBeEnabled();
  expect(screen.getByText(/^2 lines ready to save did not fit/)).toBeVisible();
});

it('shows every line with a retry when past expenses cannot be read', async () => {
  mocks.read.mockRejectedValueOnce(new Error('down'));
  await open();
  expect(amounts()).toEqual(['12.50', '7.00', '3.00']);
  expect(screen.getByText(/every line is shown/)).toBeVisible();
  expect(screen.queryByText('New merchant')).not.toBeInTheDocument();
  expect(screen.queryByText(/still need/)).not.toBeInTheDocument();
  fireEvent.click(
    screen.getByRole('button', { name: 'Retry duplicate check' })
  );
  expect(
    await screen.findByRole('button', { name: /^Ready \(/ })
  ).toBeVisible();
});

it('goes to the line Save stopped on', async () => {
  await open();
  fireEvent.click(ready());
  fireEvent.change(screen.getByLabelText('SGD billed amount'), {
    target: { value: '13.00' },
  });
  fireEvent.click(ready());
  mocks.read.mockResolvedValue([
    expense('Known Market', 'food_drink', '2026-12-20', 13),
  ]);
  fireEvent.click(screen.getByRole('button', { name: 'Save 1 expense' }));
  await screen.findByText(/Nothing was saved/);
  await waitFor(() =>
    expect(document.activeElement).toHaveTextContent('Possible duplicate')
  );
  expect(document.activeElement?.tagName).toBe('FIELDSET');
  expect(mocks.insert).not.toHaveBeenCalled();
});

it('keeps merchants and totals off the screen while amounts are hidden', async () => {
  await open();
  fireEvent.click(
    screen.getByRole('button', { name: 'Hide amounts', hidden: true })
  );
  expect(document.body.textContent).not.toContain('NEW CAFE');
  expect(document.body.textContent).not.toContain('12.50');
  expect(document.body.textContent).not.toContain('10.00');
});

it('keeps the count while a card of the every-line view has focus', async () => {
  await open();
  await selectValue(screen.getByLabelText('Show transactions'), 'expenses');
  fireEvent.focus(screen.getAllByLabelText('Item / Brand')[1]);
  expect(
    screen.getByText('2 lines still need you and will not be imported')
  ).toBeVisible();
  await userEvent.click(screen.getByLabelText('Show transactions'));
  expect(
    screen.getByRole('option', { name: 'Needs you (2)' })
  ).toBeInTheDocument();
});

it('counts only ticked lines as ready and says how many are not', async () => {
  mocks.extract.mockResolvedValue(
    statement('20 DEC KNOWN MARKET 12.50', '21 DEC KNOWN MARKET 7.00')
  );
  await open();
  await userEvent.click(ready());
  await userEvent.click(
    screen.getAllByRole('checkbox', { name: /Select expense/ })[0]
  );
  expect(ready()).toHaveTextContent('Ready (1 · SGD 7.00)');
  expect(ready()).toHaveTextContent('1 not ticked');
  expect(screen.getByRole('button', { name: 'Save 1 expense' })).toBeEnabled();
});

it('moves a left card only after the pointer press has finished', async () => {
  mocks.extract.mockResolvedValue(
    statement('20 DEC TWIN SHOP 5.00', '20 DEC TWIN SHOP 5.00')
  );
  await open();
  const boxes = () =>
    screen.getAllByRole('checkbox', { name: /Select expense/ });
  await userEvent.click(boxes()[0]);
  // A press that moves focus off the card, held before it is let go.
  const outside = screen.getByRole('button', {
    name: 'About statement import',
  });
  fireEvent.pointerDown(outside);
  act(() => outside.focus());
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  expect(
    screen.queryByRole('button', { name: /^Ready \(/ })
  ).not.toBeInTheDocument();
  fireEvent.pointerUp(outside);
  await waitFor(() => expect(ready()).toHaveTextContent('Ready (1 ·'));
});

it('keeps the left card in place while a press enters another', async () => {
  mocks.extract.mockResolvedValue(
    statement('20 DEC TWIN SHOP 5.00', '20 DEC TWIN SHOP 5.00')
  );
  await open();
  const boxes = () =>
    screen.getAllByRole('checkbox', { name: /Select expense/ });
  await userEvent.click(boxes()[0]);
  const next = boxes()[1];
  fireEvent.pointerDown(next);
  act(() => next.focus());
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  expect(boxes()).toHaveLength(2);
  expect(next).toBeInTheDocument();
  fireEvent.pointerCancel(next);
  await waitFor(() => expect(ready()).toHaveTextContent('Ready (1 ·'));
  expect(next).toHaveFocus();
});

it('announces a group choice once, not with every later count', async () => {
  await open();
  await selectValue(category('NEW CAFE'), 'shopping');
  expect(screen.getByText(/Shopping set for 2 lines/)).toBeInTheDocument();
  await userEvent.click(ready());
  await userEvent.click(
    screen.getAllByRole('checkbox', { name: /Select expense/ })[0]
  );
  await waitFor(() =>
    expect(screen.queryByText(/Shopping set for/)).not.toBeInTheDocument()
  );
});

it('groups thousands in totals and keeps them off the screen while hidden', async () => {
  mocks.extract.mockResolvedValue(
    statement('20 DEC KNOWN MARKET 1,200.00', '21 DEC NEW CAFE 1,500.00')
  );
  await open();
  expect(ready()).toHaveTextContent('Ready (1 · SGD 1,200.00)');
  expect(screen.getByText('1 selected · SGD 1,200.00')).toBeVisible();
  const group = screen.getByRole('group', { name: 'NEW CAFE' });
  expect(within(group).getByText('SGD 1,500.00')).toBeVisible();
  fireEvent.click(
    screen.getByRole('button', { name: 'Hide amounts', hidden: true })
  );
  expect(document.body).not.toHaveTextContent(/1,?200|1,?500/);
});

it('groups thousands on the done screen', async () => {
  mocks.extract.mockResolvedValue(statement('20 DEC KNOWN MARKET 1,200.00'));
  await open();
  fireEvent.click(screen.getByRole('button', { name: 'Save 1 expense' }));
  await screen.findByText('1 expense saved');
  expect(document.body).toHaveTextContent('SGD 1,200.00 from your');
  fireEvent.click(
    screen.getByRole('button', { name: 'Hide amounts', hidden: true })
  );
  expect(document.body).not.toHaveTextContent(/1,?200/);
});

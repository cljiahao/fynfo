// @vitest-environment jsdom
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
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  open: vi.fn(),
  extract: vi.fn(),
  render: vi.fn(),
  destroy: vi.fn(),
  read: vi.fn(),
  insert: vi.fn(),
  detect: vi.fn(),
  parse: vi.fn(),
}));
vi.mock('@/features/import-review/lib/statement-bank-detect', async () => {
  const actual = await vi.importActual<
    typeof import('@/features/import-review/lib/statement-bank-detect')
  >('@/features/import-review/lib/statement-bank-detect');
  return {
    detectStatementBank: (
      lines: Parameters<typeof actual.detectStatementBank>[0]
    ) => mocks.detect() ?? actual.detectStatementBank(lines),
  };
});
vi.mock('@/features/import-review/lib/statement-parser', async () => {
  const actual = await vi.importActual<
    typeof import('@/features/import-review/lib/statement-parser')
  >('@/features/import-review/lib/statement-parser');
  return {
    ...actual,
    parseStatementLines: (
      ...args: Parameters<typeof actual.parseStatementLines>
    ) => {
      mocks.parse(args[1]);
      return actual.parseStatementLines(...args);
    },
  };
});
// Paging behaviour is page-size agnostic; a small page keeps the DOM small, as
// jsdom queries on twenty dense cards time out under V8 coverage instrumentation.
vi.mock('@/features/import-review/constants', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('@/features/import-review/constants')
  >()),
  STATEMENT_ROWS_PER_PAGE: 5,
}));
vi.mock('@/features/import-review/lib/local-pdf', () => ({
  openLocalStatementPdf: mocks.open,
}));
vi.mock('@/features/merchant-rules/actions/rulebook-actions', () => ({
  getMerchantRulebook: async () => null,
  saveMerchantRulebook: vi.fn(),
}));
vi.mock('@/features/expenses', async () => ({
  ...(await import('@/features/expenses/lib/import-expense')),
  ...(await import('@/features/expenses/lib/split-amounts')),
  ...(await import('@/features/expenses/components/split-dialog')),
  useDistinctPeople: () => ({ data: ['Alex'] }),
  useCardMap: () => ({ data: [] }),
  cardLabelsForBank: () => [],
  resolveCardLabel: () => null,
  EXPENSE_TYPE_LABELS: { other: 'Other', groceries: 'Groceries' },
  EXPENSE_KEY: ['expenses'],
  IMPORT_SAVE_LIMIT: 500,
  IMPORT_SAVE_GROUP_SIZE: 20,
  IMPORT_SAVE_MAX_BYTES: 512 * 1024,
  IMPORT_REQUEST_TIMEOUT_MS: 30_000,
  getExpenses: mocks.read,
  getExpensesInRange: (from: string, to: string) => mocks.read(from, to),
  insertImportedExpense: mocks.insert,
  insertImportedExpenses: async (inputs: unknown[]) =>
    Promise.all(
      inputs.map((input) =>
        mocks.insert(input).catch(() => ({
          id: (input as { id: string }).id,
          status: 'unconfirmed',
        }))
      )
    ),
}));
beforeEach(() => {
  vi.clearAllMocks();
  mocks.detect.mockReturnValue(undefined);
  mocks.extract.mockResolvedValue([
    { page: 1, line: 1, text: 'UOB' },
    { page: 1, line: 2, text: 'SGD billed' },
    { page: 1, line: 3, text: '31 DEC SYNTHETIC MARKET 12.30' },
  ]);
  mocks.render.mockResolvedValue(undefined);
  mocks.open.mockResolvedValue({
    pageCount: 2,
    extract: mocks.extract,
    render: mocks.render,
    destroy: mocks.destroy,
  });
});
afterEach(cleanup);
function setup(
  read = async () => new ArrayBuffer(4),
  size = 4,
  manual = true,
  bank = 'uob'
) {
  render(
    <AmountVisibilityProvider>
      <AmountVisibilityToggle />
      <StatementReview />
    </AmountVisibilityProvider>
  );
  fireEvent.click(screen.getByRole('button', { name: 'Review bank PDF' }));
  if (manual) {
    fireEvent.change(screen.getByLabelText('Period start'), {
      target: { value: '2025-12-15' },
    });
    fireEvent.change(screen.getByLabelText('Period end'), {
      target: { value: '2026-01-14' },
    });
  }
  if (bank !== 'auto') {
    fireEvent.change(screen.getByLabelText('Statement bank'), {
      target: { value: bank },
    });
  }
  const file = new File(['fake'], 'constructed.pdf', {
    type: 'application/pdf',
  });
  Object.defineProperty(file, 'arrayBuffer', { value: read });
  Object.defineProperty(file, 'size', { value: size });
  fireEvent.change(screen.getByLabelText('Bank statement PDF'), {
    target: { files: [file] },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Extract for review' }));
}
it('keeps secondary information closed until requested without hiding editable fields or blockers', async () => {
  setup();
  expect(await screen.findByText(/1 expense suggestions/)).toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: 'Change statement' })
  ).toBeVisible();
  expect(screen.getByRole('button', { name: 'Merchant rules' })).toBeVisible();
  expect(screen.queryByLabelText('Bank statement PDF')).not.toBeInTheDocument();
  expect(screen.getAllByRole('dialog')).toHaveLength(1);
  expect(
    screen.getByRole('button', { name: 'About transaction selection' })
  ).toBeVisible();
  expect(screen.queryByText('Include expense')).not.toBeInTheDocument();

  expect(screen.getByLabelText('Item / Brand')).toBeVisible();
  expect(screen.getByLabelText('SGD billed amount')).toBeVisible();
  expect(screen.getByLabelText('Classification')).not.toBeVisible();
  fireEvent.click(screen.getByText('Description and details'));
  expect(screen.getByLabelText('Classification')).toBeVisible();
  fireEvent.click(screen.getByText('Description and details'));
  fireEvent.change(screen.getByLabelText('SGD billed amount'), {
    target: { value: '-1.00' },
  });
  expect(
    screen.getByText(
      'Enter a positive SGD amount with exactly two decimal places.'
    )
  ).toBeVisible();
  expect(mocks.insert).not.toHaveBeenCalled();
});
it('reviews editable drafts, keeps provenance, navigates source pages and clears locally', async () => {
  setup();
  expect(await screen.findByText(/1 expense suggestions/)).toBeVisible();
  expect(screen.getByLabelText('SGD billed amount')).toHaveValue('12.30');
  fireEvent.change(screen.getByLabelText('Item / Brand'), {
    target: { value: 'Edited draft' },
  });
  fireEvent.change(screen.getByLabelText('Category'), {
    target: { value: 'groceries' },
  });
  fireEvent.click(screen.getByRole('button', { name: /View source page/ }));
  fireEvent.click(screen.getByText('Source text'));
  expect(
    screen.getByText(/Source page 1, line 3: 31 DEC SYNTHETIC MARKET/)
  ).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
  await waitFor(() =>
    expect(mocks.render).toHaveBeenCalledWith(
      2,
      expect.any(HTMLCanvasElement),
      expect.objectContaining({ highlight: [] })
    )
  );
  fireEvent.click(screen.getByRole('button', { name: 'Extracted' }));
  expect(screen.getByLabelText('Item / Brand')).toHaveValue('Edited draft');
  expect(screen.getByLabelText('Category')).toHaveValue('groceries');
  expect(
    screen.queryByRole('button', { name: /^Save \d+ expenses?$/ })
  ).not.toBeInTheDocument();
  expect(mocks.insert).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Change statement' }));
  expect(screen.getByLabelText('Bank statement PDF')).toBeVisible();
  expect(mocks.destroy).toHaveBeenCalled();
  expect(screen.queryByText(/source rows:/)).not.toBeInTheDocument();
});
it('follows the focused draft to its source page while keeping secondary details closed', async () => {
  mocks.extract.mockResolvedValue([
    { page: 1, line: 1, text: 'UOB' },
    { page: 1, line: 2, text: '31 DEC FIRST MARKET SGD 12.30' },
    { page: 2, line: 1, text: '01 JAN SECOND MARKET SGD 20.00' },
  ]);
  setup();
  const descriptions = await screen.findAllByLabelText('Item / Brand');
  expect(
    screen.getAllByRole('button', { name: /View source page/ })
  ).toHaveLength(2);
  fireEvent.focus(descriptions[1]);
  await waitFor(() =>
    expect(mocks.render).toHaveBeenLastCalledWith(
      2,
      expect.any(HTMLCanvasElement),
      expect.objectContaining({ highlight: [1] })
    )
  );
  expect(
    screen.getByText(/Source page 2, line 1: 01 JAN SECOND MARKET/)
  ).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Extracted' })).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  expect(
    screen
      .getAllByText('Description and details')
      .every((element) => !element.closest('details')!.open)
  ).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Previous page' }));
  expect(screen.queryByText(/Source page 2, line 1:/)).not.toBeInTheDocument();
  fireEvent.focus(descriptions[0]);
  expect(
    screen.getByText(/Source page 1, line 2: 31 DEC FIRST MARKET/)
  ).toBeInTheDocument();
  expect(mocks.insert).not.toHaveBeenCalled();
});
it('opens the first transaction page when a statement begins with a cover page', async () => {
  mocks.extract.mockResolvedValue([
    { page: 1, line: 1, text: 'UOB' },
    { page: 2, line: 1, text: '31 DEC FIRST MARKET SGD 12.30' },
  ]);
  setup();
  await screen.findByLabelText('Item / Brand');
  await waitFor(() =>
    expect(mocks.render).toHaveBeenLastCalledWith(
      2,
      expect.any(HTMLCanvasElement),
      expect.objectContaining({ highlight: [1] })
    )
  );
  expect(
    screen.getByText(/Source page 2, line 1: 31 DEC FIRST MARKET/)
  ).toBeInTheDocument();
});
it('updates classification counts, preserves the suggestion and restores it without changing other edits', async () => {
  setup();
  expect(await screen.findByText(/1 expense suggestions/)).toBeVisible();
  fireEvent.change(screen.getByLabelText('Show transactions'), {
    target: { value: 'all' },
  });
  screen.getByText('Description and details').closest('details')!.open = true;
  fireEvent.change(screen.getByLabelText('Classification'), {
    target: { value: 'other_credit' },
  });
  expect(
    screen.getByText(/0 expense suggestions, 0 unresolved, 1 excluded/)
  ).toBeInTheDocument();
  expect(screen.getByText(/Suggested: Expense/)).toBeInTheDocument();
  expect(
    screen.getByText('Your classification overrides the suggestion.')
  ).toBeVisible();
  fireEvent.change(screen.getByLabelText('Item / Brand'), {
    target: { value: 'My correction' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Restore suggestion' }));
  expect(screen.getByLabelText('Classification')).toHaveValue('expense');
  expect(screen.getByLabelText('Item / Brand')).toHaveValue('My correction');
  expect(
    screen.getByText(/1 expense suggestions, 0 unresolved, 0 excluded/)
  ).toBeVisible();
  expect(
    screen.queryByText('Your classification overrides the suggestion.')
  ).not.toBeInTheDocument();
  screen.getByText('Description and details').closest('details')!.open = true;
  fireEvent.change(screen.getByLabelText('Classification'), {
    target: { value: 'unknown' },
  });
  expect(
    screen.getByText(/0 expense suggestions, 1 unresolved, 0 excluded/)
  ).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: /View source page/ }));
  fireEvent.click(screen.getByText('Source text'));
  expect(screen.getByText(/31 DEC SYNTHETIC MARKET 12.30/)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Extracted' }));
  expect(screen.getByLabelText('Classification')).toHaveValue('unknown');
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  fireEvent.click(screen.getByRole('button', { name: 'Review bank PDF' }));
  expect(screen.queryByLabelText('Classification')).not.toBeInTheDocument();
});
it('keeps source credit blockers after expense overrides and prevents summary classification', async () => {
  mocks.extract.mockResolvedValue([
    { page: 1, line: 1, text: 'UOB' },
    { page: 1, line: 2, text: '31 DEC CARD PAYMENT SGD 100.00 CR' },
    { page: 1, line: 3, text: '31 DEC TOTAL BALANCE SGD 100.00' },
  ]);
  setup();
  expect(
    await screen.findByText(/1 expense suggestions, 0 unresolved, 1 excluded/)
  ).toBeVisible();
  fireEvent.change(screen.getByLabelText('Show transactions'), {
    target: { value: 'all' },
  });
  const repayment = within(
    screen.getByRole('group', { name: 'Row 1: Expense suggestion' })
  );
  expect(repayment.getByLabelText('Classification')).toHaveValue(
    'card_repayment'
  );
  fireEvent.change(repayment.getByLabelText('Classification'), {
    target: { value: 'expense' },
  });
  fireEvent.change(repayment.getByLabelText('SGD billed amount'), {
    target: { value: '100.00' },
  });
  expect(
    screen.getByText(/0 expense suggestions, 1 unresolved, 1 excluded/)
  ).toBeVisible();
  fireEvent.click(
    repayment.getByRole('button', { name: 'Why this credit is excluded' })
  );
  expect(screen.getByText(/A source credit cannot be converted/)).toBeVisible();
  fireEvent.keyDown(screen.getByText(/A source credit cannot be converted/), {
    key: 'Escape',
  });
  repayment.getByText('Description and details').closest('details')!.open =
    true;
  expect(repayment.getByText(/Suggested: Card repayment/)).toBeVisible();
  const summary = within(
    screen.getByRole('group', { name: 'Row 2: Excluded from expenses' })
  );
  expect(summary.getByLabelText('Classification')).toBeDisabled();
  fireEvent.change(summary.getByLabelText('Classification'), {
    target: { value: 'expense' },
  });
  expect(summary.getByLabelText('Classification')).toHaveValue('unknown');
  expect(
    screen.queryByRole('button', { name: /^Save \d+ expenses?$/ })
  ).not.toBeInTheDocument();
  expect(mocks.insert).not.toHaveBeenCalled();
});
it('shows invalid edited expense fields as needing review and recovers when corrected', async () => {
  setup();
  expect(await screen.findByText(/1 expense suggestions/)).toBeVisible();
  fireEvent.change(screen.getByLabelText('SGD billed amount'), {
    target: { value: '-12.30' },
  });
  expect(
    screen.getByText(/0 expense suggestions, 1 unresolved/)
  ).toBeInTheDocument();
  expect(
    screen.getByText(
      'Enter a positive SGD amount with exactly two decimal places.'
    )
  ).toBeVisible();
  fireEvent.change(screen.getByLabelText('SGD billed amount'), {
    target: { value: '12.30' },
  });
  expect(screen.getByText(/1 expense suggestions, 0 unresolved/)).toBeVisible();
  fireEvent.change(screen.getByLabelText('Date'), {
    target: { value: '2026-02-01' },
  });
  expect(
    screen.getByText('Enter a valid date within the statement period.')
  ).toBeVisible();
});
it('preserves classification through Hide/Show, rejects hidden changes and clears on owner teardown', async () => {
  setup();
  expect(await screen.findByText(/1 expense suggestions/)).toBeVisible();
  fireEvent.change(screen.getByLabelText('Show transactions'), {
    target: { value: 'all' },
  });
  const classification = screen.getByLabelText('Classification');
  fireEvent.change(classification, { target: { value: 'other_credit' } });
  fireEvent.click(
    screen.getByRole('button', { name: 'Hide amounts', hidden: true })
  );
  expect(classification).toBeDisabled();
  expect(
    screen.getByRole('button', { name: 'Restore suggestion' })
  ).toBeDisabled();
  expect(screen.getByText(/source rows:/).textContent).not.toMatch(/\d/);
  fireEvent.change(classification, { target: { value: 'expense' } });
  expect(classification).toHaveValue('other_credit');
  fireEvent.click(
    within(screen.getByRole('dialog')).getByRole('button', {
      name: 'Show amounts',
    })
  );
  expect(classification).toBeEnabled();
  expect(classification).toHaveValue('other_credit');
  expect(
    screen.getByText(/0 expense suggestions, 0 unresolved, 1 excluded/)
  ).toBeVisible();
  cleanup();
  setup();
  expect(await screen.findByLabelText('Classification')).toHaveValue('expense');
});
it('rejects size before reading or opening a worker', async () => {
  const read = vi.fn();
  setup(read, 10 * 1024 * 1024 + 1);
  expect(await screen.findByText(/Choose a PDF up to 10 MiB/)).toBeVisible();
  expect(read).not.toHaveBeenCalled();
  expect(mocks.open).not.toHaveBeenCalled();
});
it('invalidates an outstanding file read on clear', async () => {
  let finish!: (value: ArrayBuffer) => void;
  setup(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      })
  );
  fireEvent.click(screen.getByRole('button', { name: 'Clear review' }));
  await act(async () => finish(new ArrayBuffer(4)));
  expect(mocks.open).not.toHaveBeenCalled();
  expect(screen.queryByText(/source rows:/)).not.toBeInTheDocument();
});
it('destroys the session and rejects late extraction when closed', async () => {
  let finish!: (value: unknown[]) => void;
  mocks.extract.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      })
  );
  setup();
  await waitFor(() => expect(mocks.extract).toHaveBeenCalled());
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect(mocks.destroy).toHaveBeenCalled();
  await act(async () => finish([]));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});
it('shows opaque failures and destroys failed sessions', async () => {
  mocks.extract.mockRejectedValue(new Error('SYNTHETIC-PRIVATE-TEXT'));
  setup();
  expect(
    await screen.findByText(/This PDF or layout could not be extracted/)
  ).toBeVisible();
  expect(screen.queryByText(/SYNTHETIC-PRIVATE/)).not.toBeInTheDocument();
  expect(mocks.destroy).toHaveBeenCalled();
});

it('extracts without manual dates using the printed statement date', async () => {
  mocks.extract.mockResolvedValue([
    { page: 1, line: 1, text: 'UOB' },
    { page: 1, line: 2, text: 'Statement Date: 14 JAN 2026' },
    { page: 1, line: 3, text: '31 DEC MARKET SGD 12.30' },
  ]);
  setup(undefined, 4, false);
  expect(screen.getByLabelText('Period start')).not.toBeVisible();
  expect(await screen.findByLabelText('Item / Brand')).toHaveValue('MARKET');
  expect(screen.getByLabelText('Date')).toHaveValue('2025-12-31');
  fireEvent.click(screen.getByRole('button', { name: 'Change statement' }));
  expect(screen.getByLabelText('Period start')).toHaveValue('2025-12-01');
  expect(screen.getByLabelText('Period end')).toHaveValue('2026-01-14');
  expect(mocks.insert).not.toHaveBeenCalled();
});
it('retains the PDF and reveals manual dates when no reliable header is available', async () => {
  setup(undefined, 4, false);
  expect(
    await screen.findByText(/We could not read a clear statement date/)
  ).toBeVisible();
  expect(screen.getByLabelText('Period start')).toBeVisible();
  expect(screen.queryByLabelText('Item / Brand')).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Period start'), {
    target: { value: '2025-12-15' },
  });
  fireEvent.change(screen.getByLabelText('Period end'), {
    target: { value: '2026-01-14' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Extract for review' }));
  expect(await screen.findByLabelText('Date')).toHaveValue('2025-12-31');
  expect(mocks.open).toHaveBeenCalledTimes(2);
});
it('does not reuse inferred dates for a second PDF', async () => {
  mocks.extract.mockResolvedValue([
    { page: 1, line: 1, text: 'UOB' },
    { page: 1, line: 2, text: 'Statement Date: 14 JAN 2026' },
    { page: 1, line: 3, text: '31 DEC MARKET SGD 12.30' },
  ]);
  setup(undefined, 4, false);
  await screen.findByLabelText('Date');
  mocks.extract.mockResolvedValue([
    { page: 1, line: 1, text: 'UOB' },
    { page: 1, line: 2, text: 'Statement Date: 14 JAN 2027' },
    { page: 1, line: 3, text: '31 DEC MARKET SGD 12.30' },
  ]);
  fireEvent.click(screen.getByRole('button', { name: 'Change statement' }));
  const file = new File(['fake'], 'second.pdf', { type: 'application/pdf' });
  Object.defineProperty(file, 'arrayBuffer', {
    value: async () => new ArrayBuffer(4),
  });
  fireEvent.change(screen.getByLabelText('Bank statement PDF'), {
    target: { files: [file] },
  });
  expect(screen.getByLabelText('Period start')).toHaveValue('');
  fireEvent.click(screen.getByRole('button', { name: 'Extract for review' }));
  expect(await screen.findByLabelText('Date')).toHaveValue('2026-12-31');
});

it('re-extracts a corrected automatic period without reselecting the PDF and releases it on clear', async () => {
  mocks.extract.mockResolvedValue([
    { page: 1, line: 1, text: 'UOB' },
    { page: 1, line: 2, text: 'Statement Date: 14 JAN 2026' },
    { page: 1, line: 3, text: '31 DEC MARKET SGD 12.30' },
  ]);
  setup(undefined, 4, false);
  await screen.findByLabelText('Date');
  fireEvent.click(screen.getByRole('button', { name: 'Change statement' }));
  fireEvent.click(screen.getByText('Dates (optional)'));
  fireEvent.change(screen.getByLabelText('Period start'), {
    target: { value: '2025-12-15' },
  });
  expect(
    screen.getByRole('button', { name: 'Extract for review' })
  ).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: 'Extract for review' }));
  expect(await screen.findByLabelText('Date')).toHaveValue('2025-12-31');
  expect(mocks.open).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole('button', { name: 'Change statement' }));
  expect(screen.getByLabelText('Period start')).toHaveValue('2025-12-15');
  fireEvent.click(screen.getByRole('button', { name: 'Clear review' }));
  expect(
    screen.getByRole('button', { name: 'Extract for review' })
  ).toBeDisabled();
});

it('hides repayments, filters refunds and bulk-selects all eligible expenses across pages', async () => {
  mocks.extract.mockResolvedValue(
    [
      'UOB SGD billed',
      ...Array.from({ length: 7 }, (_, i) => `31 DEC MARKET ${i} SGD 12.30`),
      '31 DEC CARD PAYMENT SGD 50.00 CR',
      '31 DEC REFUND SHOP SGD 10.00 CR',
    ].map((text, index) => ({ page: 1, line: index + 1, text }))
  );
  setup();
  await screen.findAllByLabelText('Item / Brand');
  expect(screen.queryByDisplayValue('CARD PAYMENT')).not.toBeInTheDocument();
  fireEvent.click(
    screen.getByRole('button', { name: 'Select all 7 expenses' })
  );
  expect(screen.getByText('7 selected · SGD 86.10')).toBeVisible();
  expect(
    screen.getByRole('button', { name: 'Check 7 for duplicates' })
  ).toBeEnabled();
  expect(mocks.insert).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Show transactions'), {
    target: { value: 'refunds' },
  });
  expect(screen.getByLabelText('Item / Brand')).toHaveValue('REFUND SHOP');
  fireEvent.click(screen.getByRole('button', { name: 'Clear selection' }));
  expect(screen.getByText('0 selected · SGD 0.00')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Select all 1 expense' }));
  expect(screen.getByText('1 selected · SGD 10.00')).toBeVisible();
  expect(screen.getByText(/Refund: subtracts from Other/)).toBeVisible();
  fireEvent.change(screen.getByLabelText('Show transactions'), {
    target: { value: 'transfers' },
  });
  expect(screen.getByLabelText('Item / Brand')).toHaveValue('CARD PAYMENT');
  expect(screen.getByText('Does not count as spending')).toBeVisible();
  expect(
    screen.getByRole('checkbox', { name: /Select expense from page 1/ })
  ).toBeEnabled();
});
it('keeps other credits blocked until the reviewer picks a saveable kind', async () => {
  mocks.extract.mockResolvedValue(
    ['UOB SGD billed', '31 DEC MARKET SGD 3.00 CR'].map((text, index) => ({
      page: 1,
      line: index + 1,
      text,
    }))
  );
  setup();
  expect(
    await screen.findByText(/0 expense suggestions, 0 unresolved, 1 excluded/)
  ).toBeVisible();
  fireEvent.change(screen.getByLabelText('Show transactions'), {
    target: { value: 'all' },
  });
  expect(
    screen.getByRole('checkbox', { name: /Select expense from page 1/ })
  ).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Classification'), {
    target: { value: 'refund' },
  });
  expect(
    screen.getByRole('checkbox', { name: /Select expense from page 1/ })
  ).toBeEnabled();
  expect(screen.getByText(/1 expense suggestions/)).toBeVisible();
});
it('hints at a probable own-account transfer for an equal opposite amount within three days', async () => {
  mocks.extract.mockResolvedValue(
    [
      'UOB SGD billed',
      '20 DEC SHOP A SGD 40.00',
      '23 DEC SHOP B SGD 40.00 CR',
      '30 DEC SHOP C SGD 55.00',
      '26 DEC SHOP D SGD 55.00 CR',
      '31 DEC SHOP E SGD 60.00',
      '31 DEC SHOP F SGD 61.00 CR',
    ].map((text, index) => ({ page: 1, line: index + 1, text }))
  );
  setup();
  await screen.findByText(/source rows:/);
  fireEvent.change(screen.getByLabelText('Show transactions'), {
    target: { value: 'all' },
  });
  expect(
    screen.getAllByText(/Possible transfer between your own accounts/)
  ).toHaveLength(2);
  expect(screen.getByText(/matches row #2/)).toBeVisible();
  expect(screen.getByText(/matches row #1/)).toBeVisible();
});
it('previews both original values before restoring and opens row rules in a dialog', async () => {
  setup();
  await screen.findByLabelText('Item / Brand');
  fireEvent.change(screen.getByLabelText('Item / Brand'), {
    target: { value: 'My shop' },
  });
  fireEvent.change(screen.getByLabelText('Category'), {
    target: { value: 'groceries' },
  });
  fireEvent.click(screen.getByText('Description and details'));
  fireEvent.click(
    screen.getByRole('button', { name: 'Review changes / restore' })
  );
  const dialog = within(
    screen.getByRole('dialog', { name: 'Restore item and category' })
  );
  expect(dialog.getByText('Item / Brand: My shop')).toBeVisible();
  expect(dialog.getByText('Item / Brand: SYNTHETIC MARKET')).toBeVisible();
  expect(dialog.getByText('Category: Groceries')).toBeVisible();
  expect(dialog.getByText('Category: Other')).toBeVisible();
  fireEvent.click(dialog.getByRole('button', { name: 'Keep edits' }));
  expect(screen.getByLabelText('Item / Brand')).toHaveValue('My shop');
  fireEvent.click(
    screen.getByRole('button', { name: 'Review changes / restore' })
  );
  fireEvent.click(screen.getByRole('button', { name: 'Restore values' }));
  expect(screen.getByLabelText('Item / Brand')).toHaveValue('SYNTHETIC MARKET');
  expect(screen.getByLabelText('Category')).toHaveValue('other');
  fireEvent.click(screen.getByRole('button', { name: 'Create rule' }));
  expect(screen.getByRole('dialog', { name: 'Review rule' })).toBeVisible();
  expect(screen.getByLabelText('Matching words')).toHaveValue(
    'SYNTHETIC MARKET'
  );
  expect(mocks.insert).not.toHaveBeenCalled();
});
it('pins the row pager, numbers rows across pages and focuses the first card after paging', async () => {
  mocks.extract.mockResolvedValue(
    [
      'UOB SGD billed',
      ...Array.from({ length: 7 }, (_, i) => `31 DEC MARKET ${i} SGD 12.30`),
    ].map((text, index) => ({ page: 1, line: index + 1, text }))
  );
  setup();
  await screen.findAllByLabelText('Item / Brand');
  expect(screen.getByRole('listitem', { current: 'step' })).toHaveTextContent(
    'Review'
  );
  const next = screen.getByRole('button', { name: 'Next rows' });
  expect(next.parentElement).toHaveClass('sticky', 'bottom-0');
  fireEvent.click(next);
  expect(screen.getByText('Rows 6–7 of 7')).toBeInTheDocument();
  await waitFor(() => expect(document.activeElement?.tagName).toBe('FIELDSET'));
  expect(document.activeElement).toHaveTextContent('#6');
  expect(
    screen.getAllByText(/^#\d+$/).map((element) => element.textContent)
  ).toEqual(['#6', '#7']);
  for (const name of ['Original statement', 'Extracted transaction drafts'])
    expect(
      screen.getByRole('region', { name }).querySelector('[style]')
    ).toBeNull();
});

const DBS_LINES = [
  'DBS TEST CARDS',
  'DATE DESCRIPTION AMOUNT (S$)',
  'NEW TRANSACTIONS TEST USER',
  '20 DEC EXAMPLE MARKET 12.50',
].map((text, index) => ({ page: 1, line: index + 1, text }));
const SAVINGS_LINES = [
  'POSB SAVINGS ACCOUNT',
  'DATE DESCRIPTION WITHDRAWAL DEPOSIT BALANCE',
  '20 Sep EXAMPLE TRANSFER 9.99 9,999.99',
].map((text, index) => ({ page: 1, line: index + 1, text }));
const UNKNOWN_LINES = [
  'SYNTHETIC UNRELATED DOCUMENT',
  '20 DEC EXAMPLE MARKET 12.50',
].map((text, index) => ({ page: 1, line: index + 1, text }));

it('defaults the bank to Auto-detect', () => {
  render(
    <AmountVisibilityProvider>
      <StatementReview />
    </AmountVisibilityProvider>
  );
  fireEvent.click(screen.getByRole('button', { name: 'Review bank PDF' }));
  expect(screen.getByLabelText('Statement bank')).toHaveValue('auto');
});
it('detects the bank, parses with it and labels it as detected', async () => {
  mocks.extract.mockResolvedValue(DBS_LINES);
  setup(undefined, 4, true, 'auto');
  expect(await screen.findByLabelText('Item / Brand')).toHaveValue(
    'EXAMPLE MARKET'
  );
  expect(screen.getByText('Detected: DBS')).toBeVisible();
  expect(mocks.parse).toHaveBeenCalledWith('dbs');
  expect(mocks.parse).not.toHaveBeenCalledWith('auto');
});
it('keeps a manual choice and never switches to the detected bank', async () => {
  mocks.extract.mockResolvedValue(DBS_LINES);
  setup(undefined, 4, true, 'uob');
  expect(
    await screen.findByText(
      'The selected bank could not be identified in this PDF. Choose a different bank or use Auto-detect.'
    )
  ).toBeVisible();
  expect(mocks.parse).toHaveBeenCalledWith('uob');
  expect(mocks.parse).not.toHaveBeenCalledWith('dbs');
  expect(screen.queryByText(/Detected:/)).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Item / Brand')).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Statement bank'), {
    target: { value: 'dbs' },
  });
  expect(await screen.findByLabelText('Item / Brand')).toHaveValue(
    'EXAMPLE MARKET'
  );
  expect(screen.getByText('Chosen: DBS')).toBeVisible();
  expect(mocks.open).toHaveBeenCalledTimes(1);
  expect(mocks.extract).toHaveBeenCalledTimes(1);
});
it('changes the bank from the review header without reopening the PDF', async () => {
  mocks.extract.mockResolvedValue(DBS_LINES);
  setup(undefined, 4, true, 'auto');
  expect(await screen.findByText('Detected: DBS')).toBeVisible();
  mocks.parse.mockClear();
  fireEvent.change(screen.getByLabelText('Change statement bank'), {
    target: { value: 'uob' },
  });
  expect(
    await screen.findByText(/selected bank could not be identified/)
  ).toBeVisible();
  expect(mocks.parse).toHaveBeenCalledWith('uob');
  expect(mocks.open).toHaveBeenCalledTimes(1);
  expect(mocks.extract).toHaveBeenCalledTimes(1);
  fireEvent.change(screen.getByLabelText('Statement bank'), {
    target: { value: 'dbs' },
  });
  expect(await screen.findByText('Chosen: DBS')).toBeVisible();
  fireEvent.change(screen.getByLabelText('Change statement bank'), {
    target: { value: 'auto' },
  });
  expect(await screen.findByText('Detected: DBS')).toBeVisible();
  expect(mocks.open).toHaveBeenCalledTimes(1);
  expect(mocks.extract).toHaveBeenCalledTimes(1);
});
it('scopes a new merchant rule to the detected bank, never to auto', async () => {
  mocks.extract.mockResolvedValue(DBS_LINES);
  setup(undefined, 4, true, 'auto');
  await screen.findByText('Detected: DBS');
  fireEvent.click(screen.getByText('Description and details'));
  fireEvent.click(screen.getByRole('button', { name: 'Create rule' }));
  expect(screen.getByLabelText('Bank scope')).toHaveValue('dbs');
});
it('offers no save or rule control while the bank is unresolved', async () => {
  mocks.extract.mockResolvedValue(UNKNOWN_LINES);
  setup(undefined, 4, true, 'auto');
  await screen.findByText(/could not tell which bank/);
  expect(screen.queryByLabelText('Change statement bank')).toBeNull();
  expect(screen.queryByRole('button', { name: /^Save/ })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Create rule' })).toBeNull();
  expect(mocks.insert).not.toHaveBeenCalled();
  mocks.detect.mockReturnValue({ status: 'ambiguous', banks: ['dbs', 'hsbc'] });
  fireEvent.change(screen.getByLabelText('Statement bank'), {
    target: { value: 'auto' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Extract for review' }));
  await screen.findByText(/looks like DBS or HSBC/);
  expect(screen.queryByRole('button', { name: /^Save/ })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Create rule' })).toBeNull();
  expect(mocks.insert).not.toHaveBeenCalled();
});
it('labels a manual choice as chosen', async () => {
  setup();
  expect(await screen.findByText('Chosen: UOB')).toBeVisible();
});
it('parses nothing when no bank is detected, then reparses stored lines on choosing a bank without re-reading', async () => {
  mocks.extract.mockResolvedValue(
    ['UOB', 'SGD billed', '31 DEC MARKET SGD 12.30'].map((text, index) => ({
      page: 1,
      line: index + 1,
      text,
    }))
  );
  setup(undefined, 4, true, 'auto');
  expect(
    await screen.findByText(
      'We could not tell which bank this statement is from. Choose the bank above, then extract again.'
    )
  ).toBeVisible();
  expect(mocks.parse).not.toHaveBeenCalled();
  expect(screen.queryByLabelText('Item / Brand')).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Statement bank'), {
    target: { value: 'uob' },
  });
  expect(await screen.findByLabelText('Item / Brand')).toHaveValue('MARKET');
  expect(screen.getByText('Chosen: UOB')).toBeVisible();
  expect(mocks.parse).toHaveBeenCalledWith('uob');
  expect(mocks.open).toHaveBeenCalledTimes(1);
  expect(mocks.extract).toHaveBeenCalledTimes(1);
});
it('shows the savings message for a deposit-account statement with bank DBS', async () => {
  mocks.extract.mockResolvedValue(SAVINGS_LINES);
  setup(undefined, 4, true, 'dbs');
  expect(
    await screen.findByText(
      'Savings account statements are not supported yet. Import a card statement.'
    )
  ).toBeVisible();
  expect(screen.queryByLabelText('Item / Brand')).not.toBeInTheDocument();
});
it('shows no rows for an unrelated statement', async () => {
  mocks.extract.mockResolvedValue(UNKNOWN_LINES);
  setup(undefined, 4, true, 'auto');
  expect(await screen.findByText(/could not tell which bank/)).toBeVisible();
  expect(screen.queryByLabelText('Item / Brand')).not.toBeInTheDocument();
});
it('names the candidates on an ambiguous result and parses nothing', async () => {
  mocks.detect.mockReturnValue({ status: 'ambiguous', banks: ['dbs', 'hsbc'] });
  setup(undefined, 4, true, 'auto');
  expect(await screen.findByText(/looks like DBS or HSBC/)).toBeVisible();
  expect(mocks.parse).not.toHaveBeenCalled();
  mocks.detect.mockReturnValue(undefined);
  fireEvent.change(screen.getByLabelText('Statement bank'), {
    target: { value: 'uob' },
  });
  expect(await screen.findByLabelText('Item / Brand')).toBeVisible();
  expect(mocks.extract).toHaveBeenCalledTimes(1);
});
it('clears the stored lines on Clear review so a bank change needs a new extraction', async () => {
  mocks.extract.mockResolvedValue(UNKNOWN_LINES);
  setup(undefined, 4, true, 'auto');
  await screen.findByText(/could not tell which bank/);
  fireEvent.click(screen.getByRole('button', { name: 'Clear review' }));
  fireEvent.change(screen.getByLabelText('Statement bank'), {
    target: { value: 'uob' },
  });
  expect(screen.queryByLabelText('Item / Brand')).not.toBeInTheDocument();
  expect(mocks.parse).not.toHaveBeenCalled();
});

const DBS_HEADER_LINES = [
  'DBS TEST CARDS',
  'STATEMENT DATE CREDIT LIMIT MINIMUM PAYMENT PAYMENT DUE DATE',
  '15 Oct 2026 $9,999.00 $50.00 09 Nov 2026',
  'Left column Statement Date October 10, 2026',
  'DATE DESCRIPTION AMOUNT (S$)',
  'NEW TRANSACTIONS TEST USER',
  '20 SEP EXAMPLE MARKET 12.50',
].map((text, index) => ({ page: 1, line: index + 1, text }));

it('reads the period from the resolved bank header without typed dates', async () => {
  mocks.extract.mockResolvedValue(DBS_HEADER_LINES);
  setup(undefined, 4, false, 'auto');
  expect(await screen.findByText('Detected: DBS')).toBeVisible();
  expect(screen.getByLabelText('Date')).toHaveValue('2026-09-20');
  fireEvent.click(screen.getByRole('button', { name: 'Change statement' }));
  expect(screen.getByLabelText('Period start')).toHaveValue('2026-09-01');
  expect(screen.getByLabelText('Period end')).toHaveValue('2026-10-15');
});
it('re-reads a detected period for the new bank without a second extraction', async () => {
  mocks.extract.mockResolvedValue(DBS_HEADER_LINES);
  setup(undefined, 4, false, 'auto');
  expect(await screen.findByText('Detected: DBS')).toBeVisible();
  fireEvent.change(screen.getByLabelText('Change statement bank'), {
    target: { value: 'citibank' },
  });
  await screen.findByText(/selected bank could not be identified/);
  expect(screen.getByLabelText('Period start')).toHaveValue('2026-09-01');
  expect(screen.getByLabelText('Period end')).toHaveValue('2026-10-10');
  fireEvent.change(screen.getByLabelText('Statement bank'), {
    target: { value: 'dbs' },
  });
  expect(await screen.findByText('Chosen: DBS')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Change statement' }));
  expect(screen.getByLabelText('Period end')).toHaveValue('2026-10-15');
  expect(mocks.open).toHaveBeenCalledTimes(1);
  expect(mocks.extract).toHaveBeenCalledTimes(1);
});
it('asks for dates and keeps the PDF when the new bank has no readable period', async () => {
  mocks.extract.mockResolvedValue(DBS_HEADER_LINES);
  setup(undefined, 4, false, 'auto');
  expect(await screen.findByText('Detected: DBS')).toBeVisible();
  fireEvent.change(screen.getByLabelText('Change statement bank'), {
    target: { value: 'paylah' },
  });
  expect(
    await screen.findByText(/We could not read a clear statement date/)
  ).toBeVisible();
  expect(screen.queryByLabelText('Item / Brand')).not.toBeInTheDocument();
  expect(screen.getByLabelText('Period start')).toBeVisible();
  expect(mocks.destroy).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Statement bank'), {
    target: { value: 'dbs' },
  });
  expect(await screen.findByText('Chosen: DBS')).toBeVisible();
  expect(mocks.open).toHaveBeenCalledTimes(1);
  expect(mocks.extract).toHaveBeenCalledTimes(1);
});
it('keeps a typed period over detection and across a bank change', async () => {
  mocks.extract.mockResolvedValue(DBS_HEADER_LINES);
  setup(undefined, 4, true, 'auto');
  expect(await screen.findByText('Detected: DBS')).toBeVisible();
  fireEvent.change(screen.getByLabelText('Change statement bank'), {
    target: { value: 'citibank' },
  });
  await screen.findByText(/selected bank could not be identified/);
  expect(screen.getByLabelText('Period start')).toHaveValue('2025-12-15');
  expect(screen.getByLabelText('Period end')).toHaveValue('2026-01-14');
});

// @vitest-environment jsdom
import { MerchantRulesPanel } from '@/features/merchant-rules/components/merchant-rules-panel';
import type {
  MerchantRule,
  SaveRulebookInput,
} from '@/features/merchant-rules/types';
import {
  AmountVisibilityProvider,
  AmountVisibilityToggle,
} from '@/features/privacy';
import '@testing-library/jest-dom/vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { selectValue } from '../import-review/select-helpers';

const mocks = vi.hoisted(() => ({ read: vi.fn(), save: vi.fn() }));
vi.mock('@/features/merchant-rules/actions/rulebook-actions', () => ({
  getMerchantRulebook: mocks.read,
  saveMerchantRulebook: mocks.save,
}));
vi.mock('@/features/expenses', async () => ({
  EXPENSE_TYPE_LABELS: (await import('@/features/expenses/constants'))
    .EXPENSE_TYPE_LABELS,
}));

function rule(index: number): MerchantRule {
  const number = String(index).padStart(2, '0');
  return {
    id: crypto.randomUUID(),
    label: `Shop ${number}`,
    enabled: index !== 3,
    matchMode: 'exact',
    matchTexts: [`STALL ${number}`],
    bank: index % 2 ? 'uob' : null,
    displayName: null,
    category: 'other',
  };
}
function seed(count: number) {
  mocks.read.mockResolvedValue({
    id: crypto.randomUUID(),
    revision: '1',
    payload: {
      schemaVersion: 1,
      requestId: crypto.randomUUID(),
      rules: Array.from({ length: count }, (_, index) => rule(index + 1)),
    },
  });
}
beforeEach(() => {
  vi.resetAllMocks();
  seed(30);
  mocks.save.mockImplementation(async (input: SaveRulebookInput) => ({
    status: 'saved',
    revision: String(BigInt(input.expectedRevision) + BigInt(1)),
  }));
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function open() {
  render(
    <AmountVisibilityProvider>
      <AmountVisibilityToggle />
      <MerchantRulesPanel expenses={[]} />
    </AmountVisibilityProvider>
  );
  await screen.findByRole('button', { name: 'New rule' });
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'New rule' })).toBeEnabled()
  );
}
const click = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name }));
const search = (value: string) =>
  fireEvent.change(screen.getByLabelText('Search rules'), {
    target: { value },
  });
const names = () =>
  screen
    .queryAllByRole('button', { name: /^Edit rule/ })
    .map((button) => button.getAttribute('aria-label')!.slice(10));

it('shows 25 rules in name order with no status line or collapsible', async () => {
  await open();
  expect(names()).toHaveLength(25);
  expect(names()[0]).toBe('Shop 01');
  expect(screen.getByText('Showing 1–25 of 30 rules')).toBeInTheDocument();
  expect(screen.getByRole('status')).toBeEmptyDOMElement();
  // jsdom applies no CSS, so the phone card labels are read from the markup.
  for (const row of screen.getAllByRole('row').slice(1))
    for (const label of ['Matches', 'Fills in', 'Bank', 'Status'])
      expect(within(row).getByText(`${label}:`)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Manage rules' })).toBeNull();
});

it('returns to page one on a sort, search, filter or size change', async () => {
  await open();
  click('Next page');
  expect(names()[0]).toBe('Shop 26');
  click('Rule');
  expect(names()[0]).toBe('Shop 30');
  expect(screen.getByRole('columnheader', { name: 'Rule' })).toHaveAttribute(
    'aria-sort',
    'descending'
  );

  click('Next page');
  search('stall');
  expect(names()[0]).toBe('Shop 30');

  click('Next page');
  await userEvent.click(screen.getByLabelText('Status'));
  await userEvent.click(screen.getByRole('option', { name: 'Active' }));
  expect(names()[0]).toBe('Shop 30');

  click('Next page');
  // The page size select is the widget's, which gives it no name.
  await userEvent.click(screen.getAllByRole('combobox').at(-1)!);
  await userEvent.click(screen.getByRole('option', { name: '10' }));
  expect(names()[0]).toBe('Shop 30');
  expect(names()).toHaveLength(10);
});

it('filters, says when nothing matches and clears the search', async () => {
  await open();
  await selectValue(screen.getByLabelText('Bank'), 'uob');
  expect(names()).toHaveLength(15);
  search('nothing here');
  expect(
    screen.getByText('No rules match the search and filters.')
  ).toBeInTheDocument();
  click('Clear search');
  expect(names()).toHaveLength(15);
  expect(screen.getByLabelText('Search rules')).toHaveFocus();
});

it('sorts from the phone select', async () => {
  await open();
  await userEvent.click(screen.getByLabelText('Sort'));
  await userEvent.click(screen.getByRole('option', { name: 'Rule, Z–A' }));
  expect(names()[0]).toBe('Shop 30');
});

it('returns from the editor to the same page, filters and sort', async () => {
  await open();
  search('stall');
  click('Rule');
  click('Next page');
  const before = names();
  click(`Edit rule ${before[0]}`);
  expect(screen.getByRole('dialog', { name: 'Edit rule' })).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Rule name'), {
    target: { value: 'Shop 00' },
  });
  click('Save rule');
  await screen.findByText(
    'Merchant rules saved. Existing expenses are unchanged.'
  );
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(screen.getByLabelText('Search rules')).toHaveValue('stall');
  expect(screen.getByText('Showing 26–30 of 30 rules')).toBeInTheDocument();
  expect(names()).toContain('Shop 00');
});

it('asks before dropping an unsaved draft', async () => {
  await open();
  click('New rule');
  fireEvent.change(screen.getByLabelText('Rule name'), {
    target: { value: 'Draft' },
  });
  vi.mocked(window.confirm).mockReturnValue(false);
  click('Cancel rule edit');
  expect(screen.getByLabelText('Rule name')).toHaveValue('Draft');
  vi.mocked(window.confirm).mockReturnValue(true);
  click('Cancel rule edit');
  expect(names()).toHaveLength(25);
});

it('steps back a page when a delete empties the last one', async () => {
  seed(26);
  await open();
  click('Next page');
  const bin = screen.getByRole('button', { name: 'Delete rule Shop 26' });
  bin.focus();
  const frame = bin.closest('[data-slot="table-frame"]');
  click('Delete rule Shop 26');
  await waitFor(() =>
    expect(screen.getByText('Showing 1–25 of 25 rules')).toBeInTheDocument()
  );
  expect(mocks.save.mock.calls[0][0].payload.rules).toHaveLength(25);
  await waitFor(() => expect(document.activeElement).toBe(frame));
});

it('keeps the recovery button after a save conflict', async () => {
  await open();
  mocks.save.mockResolvedValueOnce({ status: 'conflict' });
  click('Edit rule Shop 01');
  click('Save rule');
  expect(
    await screen.findByRole('button', { name: 'Reload latest rules' })
  ).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Save rule' })).toBeDisabled();
  click('Reload latest rules');
  await waitFor(() => expect(names()).toHaveLength(25));
});

it.each(['the list', 'the editor'])(
  'opens the matching and limits text from the keyboard beside %s',
  async (place) => {
    await open();
    if (place === 'the editor') click('New rule');
    screen.getByRole('button', { name: 'Rule matching and limits' }).focus();
    await userEvent.keyboard('{Enter}');
    expect(
      screen.getByText(/Older Exact rules still come first/)
    ).toBeInTheDocument();
  }
);

it('reveals no rule, search or count while amounts are hidden', async () => {
  await open();
  search('stall 01');
  click('Hide amounts');
  expect(screen.queryByText('Shop 01')).not.toBeInTheDocument();
  expect(screen.queryByDisplayValue('stall 01')).not.toBeInTheDocument();
  expect(screen.queryByText(/Showing/)).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'New rule' })).toBeNull();
  click('Show amounts');
  expect(names()).toEqual(['Shop 01']);
});

const dialog = () => screen.queryByRole('dialog');
const button = (name: string) => screen.getByRole('button', { name });
const typeName = (value: string) =>
  fireEvent.change(screen.getByLabelText('Rule name'), { target: { value } });
const escape = () => userEvent.keyboard('{Escape}');
const outsideTap = async () => {
  // The dialog starts listening for outside taps a tick after it opens.
  await new Promise((resolve) => setTimeout(resolve, 0));
  await userEvent.click(
    document.querySelector('[data-slot="dialog-overlay"]')!
  );
};

it('shows rows as a framed table with a pencil and a bin', async () => {
  await open();
  const table = screen.getByRole('table');
  expect(table.closest('[data-slot="table-frame-box"]')).not.toBeNull();
  for (const header of screen.getAllByRole('columnheader')) {
    expect(header).not.toHaveClass('text-center');
    expect(header).not.toHaveClass('text-right');
  }
  expect(button('Edit rule Shop 01')).toHaveTextContent('');
  expect(button('Delete rule Shop 01')).toHaveTextContent('');
});

it.each(['New rule', 'Edit rule Shop 02'])(
  'opens %s in a dialog and returns focus to it',
  async (name) => {
    await open();
    await userEvent.click(button(name));
    const title = name === 'New rule' ? 'New rule' : 'Edit rule';
    expect(screen.getByRole('dialog', { name: title })).toBeInTheDocument();
    expect(screen.getByLabelText('Rule name')).toHaveFocus();
    await escape();
    expect(dialog()).not.toBeInTheDocument();
    await waitFor(() => expect(button(name)).toHaveFocus());
  }
);

it('closes an untouched new rule without asking', async () => {
  await open();
  for (const close of [
    () => userEvent.click(button('Close')),
    escape,
    outsideTap,
  ]) {
    await userEvent.click(button('New rule'));
    await close();
    expect(dialog()).not.toBeInTheDocument();
  }
  expect(window.confirm).not.toHaveBeenCalled();
});

it.each(['the close button', 'Escape', 'an outside tap'])(
  'asks before %s discards a typed or saved rule',
  async (way) => {
    const close = () =>
      way === 'Escape'
        ? escape()
        : way === 'an outside tap'
          ? outsideTap()
          : userEvent.click(button('Close'));
    await open();
    for (const opener of ['New rule', 'Edit rule Shop 01']) {
      await userEvent.click(button(opener));
      typeName('Draft');
      vi.mocked(window.confirm).mockReturnValue(false);
      await close();
      expect(window.confirm).toHaveBeenLastCalledWith(
        'Discard the unsaved rule draft?'
      );
      expect(dialog()).toBeInTheDocument();
      vi.mocked(window.confirm).mockReturnValue(true);
      await close();
      expect(dialog()).not.toBeInTheDocument();
    }
    expect(mocks.save).not.toHaveBeenCalled();
  }
);

it('does not close while a save is in progress', async () => {
  await open();
  let finish = (_: unknown) => {};
  mocks.save.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
  await userEvent.click(button('Edit rule Shop 01'));
  click('Save rule');
  await userEvent.click(button('Close'));
  await escape();
  await outsideTap();
  expect(window.confirm).not.toHaveBeenCalled();
  expect(dialog()).toBeInTheDocument();
  finish({ status: 'saved', revision: '2' });
  await waitFor(() => expect(dialog()).not.toBeInTheDocument());
  await waitFor(() => expect(button('Edit rule Shop 01')).toHaveFocus());
  expect(screen.getByRole('status')).toHaveTextContent('Merchant rules saved.');
});

it.each([
  ['conflict', 'Reload latest rules'],
  ['unconfirmed', 'Check saved rules'],
])(
  'keeps the status and recovery button inside the dialog after %s',
  async (status, recovery) => {
    await open();
    mocks.save.mockResolvedValueOnce({ status });
    await userEvent.click(button('Edit rule Shop 01'));
    click('Save rule');
    const inside = within(screen.getByRole('dialog'));
    expect(
      await inside.findByRole('button', { name: recovery })
    ).toBeInTheDocument();
    expect(
      inside.getByText(/Rules changed elsewhere|Save unconfirmed/)
    ).toHaveAttribute('role', 'status');
    await userEvent.click(button('Close'));
    expect(button(recovery)).toBeInTheDocument();
    expect(screen.getByRole('status')).not.toBeEmptyDOMElement();
    await waitFor(() => expect(button(recovery)).toHaveFocus());
  }
);

it('keeps the load recovery on the page', async () => {
  mocks.read.mockRejectedValueOnce(new Error('offline'));
  render(
    <AmountVisibilityProvider>
      <MerchantRulesPanel expenses={[]} />
    </AmountVisibilityProvider>
  );
  expect(
    await screen.findByRole('button', { name: 'Load rules again' })
  ).toBeInTheDocument();
  expect(dialog()).not.toBeInTheDocument();
});

it('closes the dialog while hidden and brings the draft back', async () => {
  await open();
  await userEvent.click(button('New rule'));
  typeName('Private stall');
  // The toggle sits behind the modal, so it is reached past its aria-hidden.
  fireEvent.click(
    screen.getByRole('button', { name: 'Hide amounts', hidden: true })
  );
  expect(dialog()).not.toBeInTheDocument();
  expect(screen.queryByDisplayValue('Private stall')).not.toBeInTheDocument();
  expect(screen.queryByText('Shop 01')).not.toBeInTheDocument();
  click('Show amounts');
  expect(screen.getByLabelText('Rule name')).toHaveValue('Private stall');
  expect(window.confirm).not.toHaveBeenCalled();
});

it('focuses the section, not a stray control, while rules reload', async () => {
  await open();
  mocks.save.mockResolvedValueOnce({ status: 'conflict' });
  await userEvent.click(button('Edit rule Shop 01'));
  click('Save rule');
  const reload = await screen.findByRole('button', {
    name: 'Reload latest rules',
  });
  mocks.read.mockReturnValueOnce(new Promise(() => {}));
  await userEvent.click(reload);
  await waitFor(() =>
    expect(document.activeElement).toBe(
      document.querySelector('section[aria-label="Merchant rules"]')
    )
  );
});

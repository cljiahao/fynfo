// @vitest-environment jsdom
import { MerchantRulesPanel } from '@/features/merchant-rules/components/merchant-rules-panel';
import type { SuggestionExpense } from '@/features/merchant-rules/lib/suggest-rules';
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

const names = (prefix: string): SuggestionExpense[] =>
  [1, 2, 3].map((n) => ({
    item: `${prefix}*${n}`,
    date: new Date().toISOString(),
    type: 'transport',
  }));

function book(
  rules: MerchantRule[],
  version: 1 | 2 = 1,
  dismissed: string[] = []
) {
  return {
    id: crypto.randomUUID(),
    revision: '1',
    version,
    payload: {
      schemaVersion: 2,
      requestId: crypto.randomUUID(),
      rules,
      dismissed,
    },
  };
}
const seed = (rules: MerchantRule[], dismissed: string[] = []) =>
  mocks.read.mockResolvedValue(book(rules, 2, dismissed));

function saved(over: Partial<MerchantRule> = {}): MerchantRule {
  return {
    id: crypto.randomUUID(),
    label: 'Rides',
    enabled: true,
    matchMode: 'contains',
    matchTexts: ['taxi'],
    bank: null,
    displayName: null,
    category: 'transport',
    ...over,
  };
}
// None of these covers a suggested name.
const fullList = (over: Partial<MerchantRule> = {}) =>
  Array.from({ length: 500 }, (_, i) =>
    saved({
      label: `Stall ${i}`,
      matchMode: 'exact',
      matchTexts: [`stall ${i}`],
      category: 'other',
      ...(i === 0 ? over : {}),
    })
  );

beforeEach(() => {
  vi.resetAllMocks();
  mocks.read.mockResolvedValue(null);
  mocks.save.mockImplementation(async (input: SaveRulebookInput) => ({
    status: 'saved',
    revision: String(BigInt(input.expectedRevision) + BigInt(1)),
  }));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const show = (expenses: SuggestionExpense[]) =>
  render(
    <AmountVisibilityProvider>
      <AmountVisibilityToggle />
      <MerchantRulesPanel expenses={expenses} />
    </AmountVisibilityProvider>
  );
const button = (name: string) => screen.findByRole('button', { name });
const sent = () => mocks.save.mock.calls[0][0] as SaveRulebookInput;

it('adds the rule once and moves focus to the next suggestion list', async () => {
  show([...names('GRAB'), ...names('GOCAB')]);
  expect(await screen.findAllByRole('listitem')).not.toHaveLength(0);
  expect(
    screen.getAllByText(
      'An added rule also applies to statement imports, for every bank.'
    )
  ).toHaveLength(2);
  const add = await button('Add: grab');
  add.focus();
  fireEvent.click(add);
  fireEvent.click(add);
  await waitFor(() =>
    expect(
      screen.queryByRole('button', { name: 'Add: grab' })
    ).not.toBeInTheDocument()
  );
  expect(mocks.save).toHaveBeenCalledTimes(1);
  expect(sent().payload.schemaVersion).toBe(2);
  expect(sent().payload.rules).toEqual([
    expect.objectContaining({
      label: 'grab',
      enabled: true,
      matchMode: 'name_start',
      matchTexts: ['grab'],
      bank: null,
      displayName: null,
      category: 'transport',
    }),
  ]);
  await waitFor(() =>
    expect(
      screen.getByRole('region', { name: 'Suggested rules' })
    ).toHaveFocus()
  );
});

it('offers Add, Edit and Dismiss and nothing else', async () => {
  show(names('GRAB'));
  await button('Add: grab');
  const region = screen.getByRole('region', { name: 'Suggested rules' });
  expect(
    within(region)
      .getAllByRole('button')
      .map((b) => b.getAttribute('aria-label'))
  ).toEqual(['Add: grab', 'Edit: grab', 'Dismiss: grab']);
});

it('opens a prefilled form on Edit and changes nothing on Cancel', async () => {
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  show(names('GRAB'));
  fireEvent.click(await button('Edit: grab'));
  expect(screen.getByRole('dialog', { name: 'New rule' })).toBeInTheDocument();
  expect(screen.getByLabelText('Rule name')).toHaveValue('grab');
  expect(
    screen.getByRole('button', { name: 'Remove grab' })
  ).toBeInTheDocument();
  expect(screen.getByLabelText('Match type')).toHaveTextContent('Starts with');
  expect(screen.getByText(/3 saved expenses match/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel rule edit' }));
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Edit: grab' })).toHaveFocus()
  );
  expect(confirm).not.toHaveBeenCalled();
  expect(mocks.save).not.toHaveBeenCalled();
});

const rename = () =>
  fireEvent.change(screen.getByLabelText('Rule name'), {
    target: { value: 'Rides home' },
  });
const cancel = () =>
  fireEvent.click(screen.getByRole('button', { name: 'Cancel rule edit' }));
// The open dialog hides the page from the accessibility tree.
const behind = (name: string) =>
  screen.getByRole('button', { name, hidden: true });

it.each([
  ['Cancel', () => cancel()],
  [
    'Close',
    () => fireEvent.click(screen.getByRole('button', { name: 'Close' })),
  ],
])('asks before %s drops a changed suggestion form', async (_name, close) => {
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  show(names('GRAB'));
  fireEvent.click(await button('Edit: grab'));
  rename();
  close();
  expect(confirm).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('dialog')).toBeInTheDocument();
});

it('asks before dropping a chosen rule alone', async () => {
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  seed([saved()]);
  show(names('GRAB'));
  fireEvent.click(await button('Edit: grab'));
  await selectValue(screen.getByLabelText('Add to an existing rule'), 'Rides');
  cancel();
  expect(confirm).toHaveBeenCalled();
});

it('moves to another suggestion without asking only while unchanged', async () => {
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  show([...names('GRAB'), ...names('GOCAB')]);
  fireEvent.click(await button('Edit: grab'));
  fireEvent.click(behind('Edit: gocab'));
  expect(screen.getByLabelText('Rule name')).toHaveValue('gocab');
  expect(confirm).not.toHaveBeenCalled();
  rename();
  fireEvent.click(behind('Edit: grab'));
  expect(confirm).toHaveBeenCalledTimes(1);
  expect(screen.getByLabelText('Rule name')).toHaveValue('Rides home');
});

it('keeps focus by the suggestion after reloading from a conflict', async () => {
  seed([saved()]);
  mocks.save.mockResolvedValueOnce({ status: 'conflict' });
  show(names('GRAB'));
  await button('Add: grab');
  const earlier = await button('Edit rule Rides');
  earlier.focus();
  fireEvent.click(earlier);
  cancel();
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  fireEvent.click(await button('Edit: grab'));
  fireEvent.click(screen.getByRole('button', { name: 'Save rule' }));
  fireEvent.click(await button('Reload latest rules'));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await waitFor(() =>
    expect([
      screen.getByRole('button', { name: 'Edit: grab' }),
      screen.getByRole('region', { name: 'Suggested rules' }),
    ]).toContain(document.activeElement)
  );
});

it('saves the edited suggestion and focuses the remaining list', async () => {
  show([...names('GRAB'), ...names('GOCAB')]);
  fireEvent.click(await button('Edit: grab'));
  fireEvent.click(screen.getByRole('button', { name: 'Save rule' }));
  await waitFor(() =>
    expect(
      screen.getByRole('region', { name: 'Suggested rules' })
    ).toHaveFocus()
  );
  expect(sent().payload.rules).toEqual([
    expect.objectContaining({
      matchMode: 'name_start',
      matchTexts: ['grab'],
      category: 'transport',
    }),
  ]);
});

it('adds to an existing rule from Edit without creating one', async () => {
  const rides = saved();
  seed([rides]);
  show(names('GRAB'));
  fireEvent.click(await button('Edit: grab'));
  await selectValue(screen.getByLabelText('Add to an existing rule'), 'Rides');
  fireEvent.click(screen.getByRole('button', { name: 'Save rule' }));
  await waitFor(() => expect(mocks.save).toHaveBeenCalled());
  expect(sent().payload.rules).toEqual([
    { ...rides, matchTexts: ['taxi', 'grab'] },
  ]);
  await waitFor(() =>
    expect(document.activeElement).toHaveAttribute(
      'aria-labelledby',
      'merchant-rules'
    )
  );
});

it('does not offer an existing rule to a hand-made draft', async () => {
  seed([saved()]);
  show(names('GRAB'));
  fireEvent.click(await button('Edit: grab'));
  fireEvent.click(screen.getByRole('button', { name: 'Cancel rule edit' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  fireEvent.click(await button('New rule'));
  fireEvent.change(screen.getByLabelText('Names'), {
    target: { value: 'grab' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Add' }));
  expect(screen.queryByLabelText('Add to an existing rule')).toBeNull();
});

it('dismisses as a text, outside the rules list and its count', async () => {
  seed([saved()]);
  show(names('GRAB'));
  fireEvent.click(await button('Dismiss: grab'));
  await waitFor(() =>
    expect(document.activeElement).toHaveAttribute(
      'aria-labelledby',
      'merchant-rules'
    )
  );
  expect(sent().payload.dismissed).toEqual(['grab']);
  expect(sent().payload.rules).toHaveLength(1);
  expect(screen.queryByText('Suggested rules')).not.toBeInTheDocument();
  expect(screen.queryByText(/Dismissed: grab/)).not.toBeInTheDocument();
  expect(screen.getAllByRole('button', { name: /^Edit rule / })).toHaveLength(
    1
  );
  const toggle = await button('Dismissed suggestions (1)');
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByRole('button', { name: 'Restore: grab' })).toBeNull();
});

it('refuses a dismissal past the limit without saving', async () => {
  seed(
    [],
    Array.from({ length: 300 }, (_, i) => `turned down ${i}`)
  );
  show(names('GRAB'));
  fireEvent.click(await button('Dismiss: grab'));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'You have 300 dismissed suggestions. Restore some first.'
  );
  expect(mocks.save).not.toHaveBeenCalled();

  fireEvent.click(await button('Dismissed suggestions (300)'));
  fireEvent.click(await button('Restore: turned down 0'));
  expect(screen.getByRole('alert')).toBeInTheDocument();
  await button('Dismissed suggestions (299)');
  expect(screen.queryByRole('alert')).toBeNull();
}, 20_000);

it('restores a dismissal, announces it and moves focus on', async () => {
  seed([], ['grab', 'gocab']);
  show([...names('GRAB'), ...names('GOCAB')]);
  const toggle = await button('Dismissed suggestions (2)');
  expect(screen.queryByText('Suggested rules')).not.toBeInTheDocument();
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute('aria-expanded', 'true');
  const first = await button('Restore: grab');
  first.focus();
  fireEvent.click(first);
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Restore: gocab' })).toHaveFocus()
  );
  expect(
    screen.getByText('Restored. It is suggested again if it still qualifies.')
  ).toHaveAttribute('role', 'status');
  expect(sent().payload.dismissed).toEqual(['gocab']);
  expect(await button('Add: grab')).toBeEnabled();

  fireEvent.click(screen.getByRole('button', { name: 'Restore: gocab' }));
  await waitFor(() =>
    expect(document.activeElement).toHaveAttribute(
      'aria-labelledby',
      'merchant-rules'
    )
  );
  expect(screen.queryByText(/Dismissed suggestions/)).toBeNull();
  expect(
    screen.getByText('Restored. It is suggested again if it still qualifies.')
  ).toBeInTheDocument();
});

it('focuses the disclosure button after the last entry is restored', async () => {
  seed([], ['grab', 'gocab']);
  show([]);
  const toggle = await button('Dismissed suggestions (2)');
  fireEvent.click(toggle);
  fireEvent.click(await button('Restore: gocab'));
  await waitFor(() => expect(toggle).toHaveFocus());
});

it.each([
  ['conflict', 'Reload latest rules', /Rules changed elsewhere/],
  ['unconfirmed', 'Check saved rules', /Save unconfirmed/],
])('reports a %s save and blocks another', async (status, recovery, text) => {
  mocks.save.mockResolvedValue({ status });
  show(names('GRAB'));
  fireEvent.click(await button('Add: grab'));
  expect(await screen.findByText(text)).toBeInTheDocument();
  expect(await button(recovery)).toBeEnabled();
  expect(await button('Add: grab')).toBeDisabled();
  expect(await button('Edit: grab')).toBeDisabled();
  expect(await button('Dismiss: grab')).toBeDisabled();
});

it('keeps suggestions at a full list, with Add and Edit off', async () => {
  seed(fullList());
  show(names('GRAB'));
  expect(await button('Add: grab')).toBeDisabled();
  expect(await button('Add: grab')).toHaveAccessibleDescription(
    'Your rule list is full (500)'
  );
  expect(await button('Edit: grab')).toBeDisabled();
  expect(await button('Dismiss: grab')).toBeEnabled();
});

it('only adds to a qualifying rule from Edit at a full list', async () => {
  seed(
    fullList({
      label: 'Rides',
      matchMode: 'contains',
      matchTexts: ['taxi'],
      category: 'transport',
    })
  );
  show(names('GRAB'));
  expect(await button('Add: grab')).toBeDisabled();
  fireEvent.click(await button('Edit: grab'));
  await selectValue(screen.getByLabelText('Add to an existing rule'), 'Rides');
  fireEvent.click(screen.getByRole('button', { name: 'Save rule' }));
  await waitFor(() => expect(mocks.save).toHaveBeenCalled());
  expect(sent().payload.rules).toHaveLength(500);
  expect(sent().payload.rules[0].matchTexts).toEqual(['taxi', 'grab']);
});

it('shows nothing while amounts are hidden', async () => {
  seed([], ['gocab']);
  show([...names('GRAB'), ...names('GOCAB')]);
  fireEvent.click(await button('Dismissed suggestions (1)'));
  await button('Add: grab');
  fireEvent.click(screen.getByRole('button', { name: /hide/i }));
  expect(screen.queryByText('Suggested rules')).not.toBeInTheDocument();
  expect(screen.queryByText(/GRAB\*1/)).not.toBeInTheDocument();
  expect(screen.queryByText(/Dismissed suggestions/)).not.toBeInTheDocument();
  expect(screen.queryByText('gocab')).not.toBeInTheDocument();
});

it('does not suggest a text held as a dismissal', async () => {
  mocks.read.mockResolvedValue({
    ...book([], 2),
    payload: { ...book([], 2).payload, dismissed: ['grab'] },
  });
  show([...names('GRAB'), ...names('GOCAB')]);
  await button('Add: gocab');
  expect(
    screen.queryByRole('button', { name: 'Add: grab' })
  ).not.toBeInTheDocument();
});

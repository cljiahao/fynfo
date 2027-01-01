// @vitest-environment jsdom
import { MerchantRulesPanel } from '@/features/merchant-rules/components/merchant-rules-panel';
import { RuleSuggestionsLine } from '@/features/merchant-rules/components/rule-suggestions';
import { BUILT_IN_MERCHANTS } from '@/features/merchant-rules/lib/built-in-merchants';
import type { SuggestionExpense } from '@/features/merchant-rules/lib/suggest-rules';
import type {
  MerchantRule,
  MerchantRulebook,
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

const mocks = vi.hoisted(() => ({ read: vi.fn(), save: vi.fn() }));
vi.mock('@/features/merchant-rules/actions/rulebook-actions', () => ({
  getMerchantRulebook: mocks.read,
  saveMerchantRulebook: mocks.save,
}));
vi.mock('@/features/expenses', async () => ({
  EXPENSE_TYPE_LABELS: (await import('@/features/expenses/constants'))
    .EXPENSE_TYPE_LABELS,
}));

const HELP =
  'Sets a category for well-known Singapore merchants when your rules and past expenses have none.';
const SAVED = 'Merchant rules saved. Existing expenses are unchanged.';

const rule: MerchantRule = {
  id: '851af27a-e752-4aa5-8294-44b02bd911ca',
  label: 'Rides',
  enabled: true,
  matchMode: 'contains',
  matchTexts: ['taxi'],
  bank: null,
  displayName: null,
  category: 'transport',
};

function stored(
  over: Partial<MerchantRulebook['payload']> = {}
): MerchantRulebook {
  return {
    id: rule.id,
    revision: '1',
    version: 2,
    payload: {
      schemaVersion: 2,
      requestId: rule.id,
      rules: [rule],
      dismissed: ['soya'],
      ...over,
    },
  };
}

const listedNames = (type: SuggestionExpense['type']): SuggestionExpense[] =>
  [1, 2, 3].map((n) => ({
    item: `GOJEK*${n}`,
    date: new Date().toISOString(),
    type,
  }));

beforeEach(() => {
  vi.resetAllMocks();
  mocks.read.mockResolvedValue(null);
  mocks.save.mockImplementation(async (input: SaveRulebookInput) => ({
    status: 'saved',
    revision: String(BigInt(input.expectedRevision) + BigInt(1)),
  }));
});
afterEach(cleanup);

const show = (expenses: SuggestionExpense[] = []) =>
  render(
    <AmountVisibilityProvider>
      <AmountVisibilityToggle />
      <MerchantRulesPanel expenses={expenses} />
    </AmountVisibilityProvider>
  );
const checkbox = () =>
  screen.getByRole('checkbox', { name: 'Use the built-in list' });
const ready = () => waitFor(() => expect(checkbox()).toBeEnabled());
const sent = (call = 0) => mocks.save.mock.calls[call][0] as SaveRulebookInput;
const suggestion = () => screen.queryByRole('button', { name: 'Add: gojek' });

it('is a labelled section whose checkbox is described and on by default', async () => {
  show();
  expect(checkbox()).toBeDisabled();
  expect(checkbox()).not.toBeChecked();
  await ready();
  expect(checkbox()).toBeChecked();
  expect(checkbox()).toHaveAccessibleDescription(HELP);
  const section = screen.getByRole('region', { name: 'Built-in merchants' });
  expect(
    within(section).getByRole('heading', { name: 'Built-in merchants' })
  ).toBeInTheDocument();
});

it.each([
  ['on', stored(), true],
  ['off', stored({ builtInMerchants: false }), false],
  ['with no record', null, true],
])(
  'shows no choice until a read succeeds, then the one stored %s',
  async (_, book, on) => {
    let fail!: () => void;
    mocks.read.mockReturnValueOnce(
      new Promise((_resolve, reject) => {
        fail = () => reject(new Error('offline'));
      })
    );
    mocks.read.mockResolvedValue(book);
    show();
    await waitFor(() => expect(mocks.read).toHaveBeenCalled());
    expect(checkbox()).not.toBeChecked();
    expect(checkbox()).toBeDisabled();
    fail();
    const retry = await screen.findByRole('button', {
      name: 'Load rules again',
    });
    expect(checkbox()).not.toBeChecked();
    expect(checkbox()).toBeDisabled();
    fireEvent.click(retry);
    await ready();
    expect(checkbox()).toHaveAttribute('aria-checked', String(on));
  }
);

it.each([
  ['on', true],
  ['off', false],
])('keeps showing a loaded %s while reloading', async (_, on) => {
  const book = stored(on ? {} : { builtInMerchants: false });
  mocks.read.mockResolvedValue(book);
  mocks.save.mockResolvedValue({ status: 'conflict' });
  show();
  await ready();
  fireEvent.click(checkbox());
  const reload = await screen.findByRole('button', {
    name: 'Reload latest rules',
  });
  mocks.read.mockReturnValue(new Promise(() => {}));
  fireEvent.click(reload);
  await screen.findByText('Loading saved rules…');
  expect(checkbox()).toHaveAttribute('aria-checked', String(on));
  expect(checkbox()).toBeDisabled();
});

it('saves a rulebook with no rules when turned off before one exists', async () => {
  show();
  await ready();
  fireEvent.click(screen.getByText('Use the built-in list'));
  await screen.findByText(SAVED);
  expect(checkbox()).not.toBeChecked();
  expect(sent().expectedRevision).toBe('0');
  expect(sent().payload).toMatchObject({
    rules: [],
    dismissed: [],
    builtInMerchants: false,
  });
});

it('keeps rules and dismissals when turned off, and drops the field when on again', async () => {
  mocks.read.mockResolvedValue(stored());
  show();
  await ready();
  fireEvent.click(checkbox());
  await waitFor(() => expect(checkbox()).not.toBeChecked());
  await ready();
  expect(sent().payload).toMatchObject({
    rules: [rule],
    dismissed: ['soya'],
    builtInMerchants: false,
  });
  fireEvent.click(checkbox());
  await waitFor(() => expect(checkbox()).toBeChecked());
  expect(sent(1).payload).not.toHaveProperty('builtInMerchants');
  expect(sent(1).payload).toMatchObject({
    rules: [rule],
    dismissed: ['soya'],
  });
});

it('keeps the choice when a dismissal is restored or a rule is deleted', async () => {
  mocks.read.mockResolvedValue(stored({ builtInMerchants: false }));
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  show();
  await ready();
  fireEvent.click(
    screen.getByRole('button', { name: 'Dismissed suggestions (1)' })
  );
  fireEvent.click(screen.getByRole('button', { name: 'Restore: soya' }));
  await screen.findByText(SAVED);
  await ready();
  fireEvent.click(
    screen.getAllByRole('button', { name: 'Delete rule Rides' })[0]
  );
  await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(2));
  expect(sent(0).payload.builtInMerchants).toBe(false);
  expect(sent(1).payload.builtInMerchants).toBe(false);
  expect(checkbox()).not.toBeChecked();
  vi.restoreAllMocks();
});

it('stays as it was on a conflict and shows the stored choice after reloading', async () => {
  mocks.read.mockResolvedValue(stored());
  mocks.save.mockResolvedValue({ status: 'conflict' });
  show();
  await ready();
  fireEvent.click(checkbox());
  const reload = await screen.findByRole('button', {
    name: 'Reload latest rules',
  });
  expect(checkbox()).toBeChecked();
  expect(checkbox()).toBeDisabled();
  mocks.read.mockResolvedValue({
    ...stored({ builtInMerchants: false }),
    revision: '2',
  });
  fireEvent.click(reload);
  await waitFor(() => expect(checkbox()).not.toBeChecked());
  expect(checkbox()).toBeEnabled();
});

it('moves only once an unconfirmed save is checked', async () => {
  mocks.read.mockResolvedValue(stored());
  mocks.save.mockResolvedValue({ status: 'unconfirmed' });
  show();
  await ready();
  fireEvent.click(checkbox());
  const check = await screen.findByRole('button', {
    name: 'Check saved rules',
  });
  expect(checkbox()).toBeChecked();
  expect(checkbox()).toBeDisabled();
  mocks.read.mockResolvedValue({
    ...stored(),
    revision: '2',
    payload: sent().payload,
  });
  fireEvent.click(check);
  await screen.findByText('Saved rules confirmed.');
  expect(checkbox()).not.toBeChecked();
  expect(checkbox()).toBeEnabled();
});

it('does not confirm a save when the stored choice differs', async () => {
  mocks.read.mockResolvedValue(stored());
  mocks.save.mockResolvedValue({ status: 'unconfirmed' });
  show();
  await ready();
  fireEvent.click(checkbox());
  const check = await screen.findByRole('button', {
    name: 'Check saved rules',
  });
  mocks.read.mockResolvedValue({
    ...stored(),
    revision: '2',
    payload: { ...sent().payload, builtInMerchants: undefined },
  });
  fireEvent.click(check);
  await screen.findByRole('button', { name: 'Reload latest rules' });
  expect(checkbox()).toBeChecked();
});

it('has two tab stops and works from the keyboard', async () => {
  const user = userEvent.setup();
  show();
  await ready();
  const disclosure = screen.getByRole('button', {
    name: `See the list (${BUILT_IN_MERCHANTS.length})`,
  });
  expect(disclosure).toHaveAttribute('aria-expanded', 'false');
  checkbox().focus();
  await user.tab();
  expect(disclosure).toHaveFocus();
  await user.keyboard('{Enter}');
  expect(disclosure).toHaveAttribute('aria-expanded', 'true');
  await user.keyboard(' ');
  expect(disclosure).toHaveAttribute('aria-expanded', 'false');
  await user.tab({ shift: true });
  expect(checkbox()).toHaveFocus();
  await user.keyboard(' ');
  await waitFor(() => expect(checkbox()).not.toBeChecked());
  expect(checkbox()).toHaveFocus();
});

it('lists every merchant under its category heading', async () => {
  show();
  await ready();
  fireEvent.click(screen.getByRole('button', { name: /See the list/ }));
  const section = screen.getByRole('region', { name: 'Built-in merchants' });
  expect(
    within(section).getByRole('heading', { level: 4, name: 'Groceries' })
  ).toBeInTheDocument();
  expect(within(section).getAllByRole('list')).toHaveLength(
    new Set(BUILT_IN_MERCHANTS.map(({ category }) => category)).size
  );
  expect(
    within(section)
      .getAllByRole('listitem')
      .map((item) => item.textContent)
  ).toEqual(BUILT_IN_MERCHANTS.map(({ name }) => name));
});

it('is not shown while amounts are hidden', async () => {
  show();
  await ready();
  fireEvent.click(screen.getByRole('button', { name: /hide/i }));
  expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  expect(screen.queryByText('Built-in merchants')).not.toBeInTheDocument();
  expect(screen.queryByText(/See the list/)).not.toBeInTheDocument();
});

it('leaves out a suggestion the list covers until the list is off', async () => {
  show(listedNames('transport'));
  await ready();
  expect(suggestion()).not.toBeInTheDocument();
  fireEvent.click(checkbox());
  await waitFor(() => expect(suggestion()).toBeInTheDocument());
});

it('suggests a listed merchant the owner files differently', async () => {
  show(listedNames('travel'));
  await waitFor(() => expect(suggestion()).toBeInTheDocument());
});

it('counts suggestions by the same choice in the one-line link', async () => {
  const line = () =>
    render(
      <AmountVisibilityProvider>
        <RuleSuggestionsLine
          expenses={listedNames('transport')}
          onOpen={() => {}}
        />
      </AmountVisibilityProvider>
    );
  mocks.read.mockResolvedValue(stored({ builtInMerchants: false }));
  line();
  await screen.findByRole('link', { name: 'Suggested rules: 1' });
  cleanup();
  mocks.read.mockResolvedValue(stored());
  line();
  await waitFor(() => expect(mocks.read).toHaveBeenCalledTimes(2));
  expect(screen.queryByRole('link')).not.toBeInTheDocument();
});

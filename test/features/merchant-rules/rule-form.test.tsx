// @vitest-environment jsdom
import { MerchantRuleManager } from '@/features/merchant-rules/components/merchant-rule-manager';
import { useMerchantRulebook } from '@/features/merchant-rules/hooks/use-merchant-rulebook';
import { createBlankRule } from '@/features/merchant-rules/lib/blank-rule';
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
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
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

const EXPENSES: SuggestionExpense[] = [
  { item: 'Steak House', type: 'food_drink', date: '2027-01-01' },
  { item: 'Wagyu Steak', type: 'food_drink', date: '2026-12-01' },
  { item: 'Steak Apparel', type: 'shopping', date: '2026-11-01' },
];

function saved(over: Partial<MerchantRule> = {}): MerchantRule {
  return {
    id: crypto.randomUUID(),
    label: 'Steak places',
    enabled: true,
    matchMode: 'name_start',
    matchTexts: ['wagyu'],
    bank: null,
    displayName: null,
    category: 'food_drink',
    ...over,
  };
}
function seed(rules: MerchantRule[]) {
  mocks.read.mockResolvedValue({
    id: crypto.randomUUID(),
    revision: '1',
    version: 2,
    payload: {
      schemaVersion: 2,
      requestId: crypto.randomUUID(),
      rules,
      dismissed: [],
    },
  });
}
const suggestion = (over: Partial<MerchantRule> = {}): MerchantRule => ({
  ...createBlankRule(),
  label: 'House',
  matchMode: 'name_start',
  matchTexts: ['steak house'],
  category: 'food_drink',
  ...over,
});

const returned = vi.fn();
function Harness({
  start,
  expenses,
}: {
  start?: MerchantRule;
  expenses?: SuggestionExpense[];
}) {
  const rulebook = useMerchantRulebook();
  const [draft, onDraft] = useState<MerchantRule | null>(null);
  return (
    <>
      <AmountVisibilityToggle />
      {start && (
        <button type="button" onClick={() => onDraft(start)}>
          Suggestion edit
        </button>
      )}
      <MerchantRuleManager
        layout="page"
        rulebook={rulebook}
        draft={draft}
        onDraft={onDraft}
        examples={[]}
        expenses={expenses}
        fromSuggestion={!!start}
        onReturnFocus={returned}
      />
    </>
  );
}
async function open(start?: MerchantRule, expenses = EXPENSES) {
  render(
    <AmountVisibilityProvider>
      <Harness start={start} expenses={expenses} />
    </AmountVisibilityProvider>
  );
  // A full list disables New rule, so the saved rules are awaited instead.
  await waitFor(() =>
    expect(screen.queryByText('Loading saved rules…')).toBeNull()
  );
  click(start ? 'Suggestion edit' : 'New rule');
}
const click = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name }));
const box = () => screen.getByLabelText('Names');
const type = (value: string) => fireEvent.change(box(), { target: { value } });
const payload = () =>
  (mocks.save.mock.calls[0][0] as SaveRulebookInput).payload;

beforeEach(() => {
  vi.resetAllMocks();
  seed([]);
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

it('adds chips by Enter and button, ignores repeats and removes them', async () => {
  await open();
  await userEvent.type(box(), 'Kopi, Toast{Enter}');
  expect(box()).toHaveValue('');
  type('steak');
  click('Add');
  type('STEAK');
  click('Add');
  expect(screen.getAllByRole('button', { name: /^Remove / })).toHaveLength(2);
  const remove = screen.getByRole('button', { name: 'Remove steak' });
  remove.focus();
  await userEvent.keyboard('{Enter}');
  expect(screen.queryByRole('button', { name: 'Remove steak' })).toBeNull();
  expect(box()).toHaveFocus();
  expect(screen.getByText('Removed steak.')).toBeInTheDocument();
  expect(mocks.save).not.toHaveBeenCalled();
});

it('saves typed text with the chips', async () => {
  await open();
  fireEvent.change(screen.getByLabelText('Rule name'), {
    target: { value: 'Steak' },
  });
  type('steak');
  click('Add');
  type('wagyu');
  click('Save rule');
  await waitFor(() => expect(mocks.save).toHaveBeenCalled());
  expect(payload().rules[0]).toEqual(
    expect.objectContaining({
      matchMode: 'contains',
      matchTexts: ['steak', 'wagyu'],
    })
  );
  expect(payload().rules[0]).not.toHaveProperty('pendingText');
});

it('asks before dropping text left in the box, and refuses a 21st name', async () => {
  await open();
  type('kopi');
  vi.mocked(window.confirm).mockReturnValue(false);
  click('Cancel rule edit');
  expect(window.confirm).toHaveBeenCalled();
  for (let i = 0; i < 20; i++) {
    type(`shop ${i}`);
    click('Add');
  }
  type('one more');
  click('Add');
  expect(screen.getByRole('alert')).toHaveTextContent('up to 20 names');
  expect(box()).toHaveValue('one more');
});

it('asks for a name', async () => {
  await open();
  fireEvent.change(screen.getByLabelText('Rule name'), {
    target: { value: 'Steak' },
  });
  click('Save rule');
  expect(screen.getByRole('alert')).toHaveTextContent('Add at least one name.');
});

it('previews saved expenses after typing pauses', async () => {
  await open();
  await selectValue(screen.getByLabelText('Suggested category'), 'food_drink');
  type('steak');
  expect(
    await screen.findByText(
      '3 saved expenses match, such as Steak House, Wagyu Steak, Steak Apparel.'
    )
  ).toBeVisible();
  expect(
    screen.getByText('1 of them is in another category (Shopping).')
  ).toBeVisible();
  await selectValue(screen.getByLabelText('Bank scope'), 'uob');
  expect(screen.getByText(/Bank is not checked/)).toBeVisible();
  await selectValue(screen.getByLabelText('Match type'), 'name_start');
  expect(screen.getByText(/^2 saved expenses match/)).toBeVisible();
  // The modal editor takes the toggle out of the accessibility tree.
  fireEvent.click(
    screen.getByRole('button', { name: 'Hide amounts', hidden: true })
  );
  expect(screen.queryByText(/saved expenses match/)).toBeNull();
  expect(screen.queryByRole('button', { name: /^Remove / })).toBeNull();
});

it('shows no preview without saved expenses', async () => {
  render(
    <AmountVisibilityProvider>
      <Harness />
    </AmountVisibilityProvider>
  );
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'New rule' })).toBeEnabled()
  );
  click('New rule');
  type('steak');
  click('Add');
  expect(screen.queryByText(/saved expense/)).toBeNull();
  expect(screen.queryByLabelText('Add to an existing rule')).toBeNull();
});

it('converts only the old rule that is edited, and not on Cancel', async () => {
  seed([
    saved({ label: 'Old exact', matchMode: 'exact' }),
    saved({ label: 'Old phrase', matchMode: 'phrase' }),
  ]);
  render(
    <AmountVisibilityProvider>
      <Harness />
    </AmountVisibilityProvider>
  );
  await screen.findByText('Exact (old): wagyu');
  expect(screen.getByText('Contains words (old): wagyu')).toBeVisible();
  click('Edit rule Old exact');
  expect(screen.getByLabelText('Match type')).toHaveTextContent('Starts with');
  expect(screen.getByText(/Saving changes how this rule/)).toBeVisible();
  click('Cancel rule edit');
  expect(window.confirm).not.toHaveBeenCalled();
  expect(mocks.save).not.toHaveBeenCalled();
  click('Edit rule Old phrase');
  expect(screen.getByLabelText('Match type')).toHaveTextContent('Contains');
  click('Save rule');
  await waitFor(() => expect(mocks.save).toHaveBeenCalled());
  expect(payload().rules.map((rule) => rule.matchMode)).toEqual([
    'exact',
    'contains',
  ]);
});

it('drops the saved message when the editor opens again', async () => {
  seed([saved()]);
  render(
    <AmountVisibilityProvider>
      <Harness />
    </AmountVisibilityProvider>
  );
  await screen.findByRole('button', { name: 'Edit rule Steak places' });
  click('Edit rule Steak places');
  click('Save rule');
  await screen.findByText(/Merchant rules saved/);
  click('Edit rule Steak places');
  expect(screen.queryByText(/Merchant rules saved/)).toBeNull();
  click('Cancel rule edit');
  expect(screen.queryByText(/Merchant rules saved/)).toBeNull();
  click('Edit rule Steak places');
  click('Save rule');
  expect(await screen.findByText(/Merchant rules saved/)).toBeVisible();
});

it('adds the names to a chosen rule and creates none', async () => {
  const target = saved();
  seed([target]);
  await open(suggestion({ matchTexts: ['steak house', 'Wagyu'] }));
  const select = screen.getByLabelText('Add to an existing rule');
  expect(select).toHaveTextContent('No, make a new rule');
  await selectValue(select, 'Steak places');
  expect(screen.getByLabelText('Rule name')).toBeDisabled();
  expect(screen.getByLabelText('Rule name')).toHaveValue('Steak places');
  expect(screen.getByLabelText('Match type')).toBeDisabled();
  expect(screen.getByLabelText('Bank scope')).toBeDisabled();
  expect(screen.getByLabelText('Item / Brand')).toBeDisabled();
  click('Save rule');
  await waitFor(() => expect(mocks.save).toHaveBeenCalled());
  expect(payload().rules).toEqual([
    { ...target, matchTexts: ['wagyu', 'steak house'] },
  ]);
  await waitFor(() => expect(returned).toHaveBeenCalled());
});

it('unselects a chosen rule that stops qualifying and says so', async () => {
  seed([saved()]);
  await open(suggestion());
  await selectValue(
    screen.getByLabelText('Add to an existing rule'),
    'Steak places'
  );
  await selectValue(screen.getByLabelText('Suggested category'), 'shopping');
  expect(screen.queryByLabelText('Add to an existing rule')).toBeNull();
  expect(
    screen.getByText(/Steak places no longer qualifies/)
  ).toBeInTheDocument();
  await selectValue(screen.getByLabelText('Suggested category'), 'food_drink');
  expect(screen.getByLabelText('Add to an existing rule')).toHaveTextContent(
    'No, make a new rule'
  );
  expect(screen.queryByText(/no longer qualifies/)).toBeNull();
});

it('keeps the lost message apart from the list of rules', async () => {
  seed([saved()]);
  await open(suggestion());
  await selectValue(
    screen.getByLabelText('Add to an existing rule'),
    'Steak places'
  );
  await selectValue(screen.getByLabelText('Suggested category'), 'shopping');
  const region = screen
    .getByText(/Steak places no longer qualifies/)
    .closest('[role="status"]');
  expect(region).not.toHaveTextContent('can take these names');
  expect(region).not.toHaveTextContent('Rules you can add to');
});

const choose = async () =>
  selectValue(screen.getByLabelText('Add to an existing rule'), 'Steak places');

it('gives the limits button in the form a 44px target', async () => {
  await open();
  expect(
    screen.getByRole('button', { name: 'Rule matching and limits' })
  ).toHaveClass('size-11');
});

it('shows that a typed word lost the choice and a new rule follows', async () => {
  seed([saved()]);
  await open(suggestion());
  await choose();
  type('steak');
  const text = await screen.findByText(
    'Steak places no longer qualifies, so it is not selected. Saving now makes a new rule.',
    {},
    // The name is tested after a typing pause, which a loaded runner stretches.
    { timeout: 4000 }
  );
  expect(text).not.toHaveClass('sr-only');
  expect(text.closest('[role="status"]')).not.toHaveClass('sr-only');
  expect(screen.queryByRole('alert')).toBeNull();
  expect(mocks.save).not.toHaveBeenCalled();
}, 20_000);

it('saves nothing and says so when Save finds the choice unfit', async () => {
  seed([saved()]);
  await open(suggestion());
  await choose();
  type('steak');
  click('Save rule');
  const message =
    'Steak places no longer qualifies, so nothing was saved. Saving again makes a new rule.';
  expect(screen.getAllByText(message)).toHaveLength(1);
  expect(screen.getByText(message)).not.toHaveClass('sr-only');
  expect(screen.queryByRole('alert')).toBeNull();
  expect(mocks.save).not.toHaveBeenCalled();
});

it('re-tests the choice as names change', async () => {
  seed([saved()]);
  await open(suggestion());
  type('apparel');
  await waitFor(() =>
    expect(screen.getByLabelText('Add to an existing rule')).toBeInTheDocument()
  );
  await selectValue(screen.getByLabelText('Match type'), 'contains');
  click('Add');
  // The rule is Starts with, so a later word of a shopping name stays clear.
  expect(screen.getByLabelText('Add to an existing rule')).toBeVisible();
  type('steak');
  click('Add');
  expect(screen.queryByLabelText('Add to an existing rule')).toBeNull();
});

it('hides the choice for a bank and returns focus on Cancel', async () => {
  seed([saved()]);
  await open(suggestion());
  await selectValue(screen.getByLabelText('Bank scope'), 'uob');
  expect(screen.queryByLabelText('Add to an existing rule')).toBeNull();
  click('Cancel rule edit');
  await waitFor(() => expect(returned).toHaveBeenCalled());
});

const filler = () =>
  Array.from({ length: 499 }, (_, i) =>
    saved({ label: `Filler ${i}`, category: 'groceries' })
  );

it('offers only existing rules when the list is full', async () => {
  seed([saved(), ...filler()]);
  await open(suggestion());
  const select = screen.getByLabelText('Add to an existing rule');
  expect(select).toHaveTextContent('Choose a rule');
  click('Save rule');
  expect(screen.getByRole('alert')).toHaveTextContent('Choose a rule');
  await userEvent.click(select);
  expect(screen.getAllByRole('option')).toHaveLength(1);
  await userEvent.keyboard('{Escape}');
  await selectValue(screen.getByLabelText('Suggested category'), 'shopping');
  expect(screen.getByRole('button', { name: 'Save rule' })).toBeDisabled();
}, 20_000);

it('offers no other rule when a full list has none left', async () => {
  seed([saved(), ...filler()]);
  await open(suggestion());
  await choose();
  await selectValue(screen.getByLabelText('Suggested category'), 'shopping');
  expect(
    screen.getByText('Steak places no longer qualifies, so it is not selected.')
  ).toBeInTheDocument();
  expect(screen.queryByText(/Choose another rule/)).toBeNull();
}, 20_000);

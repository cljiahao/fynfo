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
} from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ read: vi.fn(), save: vi.fn() }));
vi.mock('@/features/merchant-rules/actions/rulebook-actions', () => ({
  getMerchantRulebook: mocks.read,
  saveMerchantRulebook: mocks.save,
}));

const names = (prefix: string): SuggestionExpense[] =>
  [1, 2, 3].map((n) => ({
    item: `${prefix}*${n}`,
    date: new Date().toISOString(),
    type: 'transport',
  }));

function book(rules: MerchantRule[], version: 1 | 2 = 1) {
  return {
    id: crypto.randomUUID(),
    revision: '1',
    version,
    payload: {
      schemaVersion: 2,
      requestId: crypto.randomUUID(),
      rules,
      dismissed: [],
    },
  };
}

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
  show([...names('GRAB'), ...names('GOJEK')]);
  expect(await screen.findAllByRole('listitem')).not.toHaveLength(0);
  expect(
    screen.getAllByText(
      'An added rule also applies to statement imports, for every bank.'
    )
  ).toHaveLength(2);
  const add = await button('Add rule: grab');
  add.focus();
  fireEvent.click(add);
  fireEvent.click(add);
  await waitFor(() =>
    expect(
      screen.queryByRole('button', { name: 'Add rule: grab' })
    ).not.toBeInTheDocument()
  );
  expect(mocks.save).toHaveBeenCalledTimes(1);
  expect(sent().payload.schemaVersion).toBe(1);
  expect(sent().payload.rules).toEqual([
    expect.objectContaining({
      label: 'grab',
      enabled: true,
      matchMode: 'starts',
      matchText: 'grab',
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

it('dismisses as a disabled rule and focuses the rules section', async () => {
  show(names('GRAB'));
  fireEvent.click(await button('Dismiss: grab'));
  await waitFor(() => expect(mocks.save).toHaveBeenCalled());
  expect(sent().payload.rules).toEqual([
    expect.objectContaining({ label: 'Dismissed: grab', enabled: false }),
  ]);
  await waitFor(() =>
    expect(document.activeElement).toHaveAttribute(
      'aria-labelledby',
      'merchant-rules'
    )
  );
  expect(screen.queryByText('Suggested rules')).not.toBeInTheDocument();
});

it('keeps a dismissal of a very long name within the label limit', async () => {
  const word = 'a'.repeat(256);
  show(names(word));
  fireEvent.click(await button(`Dismiss: ${word}`));
  await waitFor(() => expect(mocks.save).toHaveBeenCalled());
  expect(sent().payload.rules[0].label).toHaveLength(256);
});

it.each([
  ['conflict', 'Reload latest rules', /Rules changed elsewhere/],
  ['unconfirmed', 'Check saved rules', /Save unconfirmed/],
])('reports a %s save and blocks another', async (status, recovery, text) => {
  mocks.save.mockResolvedValue({ status });
  show(names('GRAB'));
  fireEvent.click(await button('Add rule: grab'));
  expect(await screen.findByText(text)).toBeInTheDocument();
  expect(await button(recovery)).toBeEnabled();
  expect(await button('Add rule: grab')).toBeDisabled();
  expect(await button('Dismiss: grab')).toBeDisabled();
});

it('says the list is full in place of suggestions', async () => {
  mocks.read.mockResolvedValue(
    book(
      Array.from({ length: 100 }, (_, i) => ({
        id: crypto.randomUUID(),
        label: `Stall ${i}`,
        enabled: true,
        matchMode: 'exact' as const,
        matchTexts: [`stall ${i}`],
        bank: null,
        displayName: null,
        category: 'other' as const,
      }))
    )
  );
  show(names('GRAB'));
  expect(
    await screen.findByText(/Your rule list is full \(100\)/)
  ).toBeInTheDocument();
  expect(screen.queryByText('Suggested rules')).not.toBeInTheDocument();
});

it('shows nothing while amounts are hidden', async () => {
  show(names('GRAB'));
  await button('Add rule: grab');
  fireEvent.click(screen.getByRole('button', { name: /hide/i }));
  expect(screen.queryByText('Suggested rules')).not.toBeInTheDocument();
  expect(screen.queryByText(/GRAB\*1/)).not.toBeInTheDocument();
});

it('shows a version 2 book read-only, with no suggestions', async () => {
  mocks.read.mockResolvedValue(
    book(
      [
        {
          id: crypto.randomUUID(),
          label: 'Noodles',
          enabled: true,
          matchMode: 'name_start',
          matchTexts: ['beef noodles', 'mee'],
          bank: null,
          displayName: null,
          category: 'groceries',
        },
      ],
      2
    )
  );
  show(names('GRAB'));
  expect(
    await screen.findByText(/saved by a newer version of Fynfo/)
  ).toBeInTheDocument();
  expect(screen.getByText(/beef noodles, mee/)).toBeInTheDocument();
  expect(screen.queryByText('Suggested rules')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: /new rule/i })).toBeDisabled();
  for (const name of ['Edit rule Noodles', 'Delete rule Noodles'])
    expect(screen.getByRole('button', { name })).toBeDisabled();
  expect(mocks.save).not.toHaveBeenCalled();
});

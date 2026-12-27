// @vitest-environment jsdom
import type { ExpenseData } from '@/features/expenses';
import { UnmatchedCaptures } from '@/features/import-review/components/unmatched-captures';
import '@testing-library/jest-dom/vitest';
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';

const remove = vi.hoisted(() => vi.fn());
vi.mock('@/features/expenses', () => ({
  deleteExpense: remove,
  EXPENSE_KEY: ['expenses'],
}));

afterEach(cleanup);

const expense: ExpenseData = {
  id: 'a',
  date: '2026-12-27T00:00:00.000Z',
  item: 'Invented cafe',
  info: '',
  amount: 4.5,
  type: 'other',
  splitType: 'self',
  splits: [],
};

it('deletes an unmatched capture only after saying the expense goes', async () => {
  remove.mockResolvedValue(undefined);
  render(
    <UnmatchedCaptures groups={{ unmatched: [expense], maybeNotPosted: [] }} />
  );
  const user = userEvent.setup();
  const ask = () =>
    user.click(
      screen.getByRole('button', { name: 'Delete capture Invented cafe' })
    );
  const answer = (name: string) =>
    user.click(
      within(screen.getByRole('dialog')).getByRole('button', { name })
    );

  await ask();
  expect(screen.getByRole('dialog')).toHaveTextContent(
    'Invented cafe on 27 Dec will be deleted from your expenses.'
  );
  await answer('Cancel');
  expect(remove).not.toHaveBeenCalled();

  await ask();
  await answer('Delete');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(remove).toHaveBeenCalledWith('a');
  expect(screen.queryByText(/Invented cafe/)).toBeNull();
});

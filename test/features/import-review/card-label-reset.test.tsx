// @vitest-environment jsdom
import { StatementReview } from '@/features/import-review';
import { AmountVisibilityProvider } from '@/features/privacy';
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('@/features/merchant-rules/actions/rulebook-actions', () => ({
  getMerchantRulebook: async () => null,
  saveMerchantRulebook: vi.fn(),
}));
vi.mock('@/features/expenses', async () => ({
  ...(await import('@/features/expenses/lib/import-expense')),
  ...(await import('@/features/expenses/lib/split-amounts')),
  ...(await import('@/features/expenses/components/split-dialog')),
  ...(await import('@/features/expenses/lib/card-map')),
  useDistinctPeople: () => ({ data: [] }),
  useCardMap: () => ({
    data: [
      { walletCard: 'DBS Altitude', bank: 'dbs', cardLabel: 'Altitude 1234' },
    ],
  }),
  EXPENSE_TYPE_LABELS: {},
  EXPENSE_KEY: ['expenses'],
  getExpenses: vi.fn(),
  getExpensesInRange: vi.fn(),
  deleteExpense: vi.fn(),
  insertImportedExpenses: vi.fn(),
}));

afterEach(cleanup);

it('clears the chosen card label when the bank returns to Auto-detect', () => {
  render(
    <AmountVisibilityProvider>
      <StatementReview />
    </AmountVisibilityProvider>
  );
  fireEvent.click(screen.getByRole('button', { name: 'Review bank PDF' }));
  fireEvent.change(screen.getByLabelText('Statement bank'), {
    target: { value: 'dbs' },
  });
  const card = screen.getByLabelText('Which card is this statement?');
  fireEvent.change(card, { target: { value: 'Altitude 1234' } });
  expect(card).toHaveValue('Altitude 1234');

  fireEvent.change(screen.getByLabelText('Statement bank'), {
    target: { value: 'auto' },
  });
  expect(screen.getByLabelText('Which card is this statement?')).toHaveValue(
    ''
  );
});

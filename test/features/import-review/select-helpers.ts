import { EXPENSE_TYPE_LABELS } from '@/features/expenses/constants';
import {
  STATEMENT_BANKS,
  STATEMENT_CLASSIFICATIONS,
} from '@/features/import-review/constants';
import { MERCHANT_MATCH_MODE_LABELS } from '@/features/merchant-rules/constants';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect } from 'vitest';

// Radix Select calls these pointer and scroll APIs, which jsdom does not implement.
if (typeof HTMLElement !== 'undefined') {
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
}

const FILTER_LABELS: Record<string, string> = {
  expenses: 'Expenses to review',
  'expenses-refunds': 'Expenses and refunds',
  refunds: 'Refunds',
  transfers: 'Transfers and repayments',
  all: 'All statement rows',
  duplicates: 'Possible duplicates',
};

/** Every visible label a select value can carry, since several selects reuse value names. */
function labelsFor(value: string): string[] {
  const labels: string[] = [];
  if (value === 'auto') labels.push('Auto-detect');
  if (value === '')
    labels.push('None / not mapped', 'All banks', 'Keep current category');
  const bank = STATEMENT_BANKS.find((entry) => entry.value === value);
  if (bank) labels.push(bank.label, bank.label.toUpperCase());
  labels.push(value.toUpperCase());
  const classification = STATEMENT_CLASSIFICATIONS.find(
    (entry) => entry.value === value
  );
  if (classification) labels.push(classification.label);
  const category = (EXPENSE_TYPE_LABELS as Record<string, string>)[value];
  if (category) labels.push(category);
  const mode = (MERCHANT_MATCH_MODE_LABELS as Record<string, string>)[value];
  if (mode) labels.push(mode);
  if (FILTER_LABELS[value]) labels.push(FILTER_LABELS[value]);
  labels.push(value);
  return labels;
}

export async function selectValue(trigger: HTMLElement, value: string) {
  await userEvent.click(trigger);
  const listbox = await screen.findByRole('listbox');
  const wanted = labelsFor(value);
  const options = within(listbox).getAllByRole('option');
  const option =
    options.find((candidate) =>
      wanted.some((label) => candidate.textContent === label)
    ) ??
    options.find((candidate) =>
      wanted.some((label) => candidate.textContent?.startsWith(label))
    );
  if (!option) throw new Error(`No option for "${value}"`);
  await userEvent.click(option);
}

export function expectSelected(trigger: HTMLElement, label: string) {
  expect(trigger.textContent?.trim()).toBe(label);
}

/** The review opens on the lines that need the owner; this waits out the
 * automatic check and switches to the view that shows every line's card. */
export async function showEveryLine() {
  await screen.findByLabelText('Show transactions', {}, { timeout: 5000 });
  await waitFor(() => {
    expect(
      screen.queryByText(/Checking against your saved expenses/)
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText('Show transactions')).toBeEnabled();
  });
  await selectValue(screen.getByLabelText('Show transactions'), 'expenses');
}

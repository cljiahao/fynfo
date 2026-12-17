// @vitest-environment jsdom
import { StatementSourceForm } from '@/features/import-review/components/statement-source-form';
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { expectSelected, selectValue } from '../import-review/select-helpers';

vi.mock('@/features/privacy', () => ({
  useAmountVisibility: () => ({ hidden: false, canReveal: () => true }),
}));
afterEach(cleanup);

function renderForm(cardLabels: string[], cardLabel: string | null) {
  const onCardLabelChange = vi.fn();
  render(
    <StatementSourceForm
      controlId="t"
      bank="dbs"
      cardLabels={cardLabels}
      cardLabel={cardLabel}
      onCardLabelChange={onCardLabelChange}
      from=""
      to=""
      manualPeriod={false}
      detectedBasis={null}
      busy={false}
      fileName={null}
      onBankChange={vi.fn()}
      onFileChange={vi.fn()}
      onPeriodChange={vi.fn()}
      onUsePdfDates={vi.fn()}
      onClear={vi.fn()}
      onExtract={vi.fn()}
    />
  );
  return onCardLabelChange;
}

it('hides the selector when the bank has no mapped cards', () => {
  renderForm([], null);
  expect(screen.queryByLabelText('Which card is this statement?')).toBeNull();
});

it('offers mapped labels plus a none option and reports the selection', async () => {
  const onChange = renderForm(['DBS Alpha', 'DBS Beta'], 'DBS Alpha');
  const select = screen.getByLabelText('Which card is this statement?');
  expectSelected(select, 'DBS Alpha');
  await userEvent.click(select);
  expect(
    screen.getByRole('option', { name: 'None / not mapped' })
  ).toBeVisible();
  await userEvent.keyboard('{Escape}');
  await selectValue(select, 'DBS Beta');
  expect(onChange).toHaveBeenCalledWith('DBS Beta');
  await selectValue(select, '');
  expect(onChange).toHaveBeenLastCalledWith(null);
});

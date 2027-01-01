// @vitest-environment jsdom
import { PlannerExpensesChoice } from '@/features/assets/components/planner-expenses-choice';
import type { ExpensesChoice } from '@/features/assets/lib/planner-expenses';
import {
  AmountVisibilityProvider,
  useAmountVisibility,
} from '@/features/privacy';
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(cleanup);

function Hide() {
  const { hideAmounts } = useAmountVisibility();
  return (
    <button type="button" onClick={hideAmounts}>
      hide
    </button>
  );
}

function Harness({
  initial = 'avg12',
  avg3 = 2500,
  onChange,
}: {
  initial?: ExpensesChoice;
  avg3?: number;
  onChange: (choice: ExpensesChoice) => void;
}) {
  const [choice, setChoice] = useState<ExpensesChoice>(initial);
  const basis = typeof choice === 'number' ? 'own' : choice;
  return (
    <PlannerExpensesChoice
      avg12={3000}
      avg3={avg3}
      ownAmount={typeof choice === 'number' ? choice : null}
      chosen={basis}
      effective={basis}
      onChange={(next) => {
        onChange(next);
        setChoice(next);
      }}
    />
  );
}

function show(props: { initial?: ExpensesChoice; avg3?: number } = {}) {
  const onChange = vi.fn();
  const view = render(
    <AmountVisibilityProvider>
      <Hide />
      <Harness {...props} onChange={onChange} />
    </AmountVisibilityProvider>
  );
  return { ...view, onChange };
}

const radio = (name: RegExp) => screen.getByRole('radio', { name });
const imports = 'Check recent expenses are all imported.';

describe('PlannerExpensesChoice', () => {
  it('offers the three bases, starting on the 12-month average', () => {
    show();
    expect(screen.getByRole('group', { name: 'Plan on' })).toBeInTheDocument();
    expect(radio(/12-month average \$3,000\.00/)).toBeChecked();
    expect(radio(/3-month average \$2,500\.00/)).not.toBeChecked();
    expect(screen.queryByLabelText('Monthly expenses')).toBeNull();
    expect(screen.queryByText(imports)).toBeNull();
  });

  it('asks to check imports when the 3-month average is 5% or more lower', async () => {
    const { onChange } = show({ avg3: 2850 });
    await userEvent.click(radio(/3-month/));
    expect(onChange).toHaveBeenLastCalledWith('avg3');
    expect(screen.getByText(imports)).toBeInTheDocument();
  });

  it('says nothing for a smaller drop', () => {
    show({ initial: 'avg3', avg3: 2900 });
    expect(screen.queryByText(imports)).toBeNull();
  });

  it('prefills the own figure and keeps the radio while it is retyped', async () => {
    const { onChange } = show({ initial: 'avg3' });
    await userEvent.click(radio(/My own figure/));
    expect(onChange).toHaveBeenLastCalledWith(2500);
    const input = screen.getByLabelText('Monthly expenses');
    expect(input).toHaveValue(2500);

    onChange.mockClear();
    await userEvent.clear(input);
    expect(onChange).not.toHaveBeenCalled();
    expect(radio(/My own figure/)).toBeChecked();
    await userEvent.type(input, '1800');
    expect(onChange).toHaveBeenLastCalledWith(1800);
  });

  it('returns to the 12-month average when left blank', async () => {
    const { onChange } = show({ initial: 1800 });
    await userEvent.clear(screen.getByLabelText('Monthly expenses'));
    await userEvent.tab();
    expect(onChange).toHaveBeenLastCalledWith('avg12');
    expect(radio(/12-month/)).toBeChecked();
  });

  it('is disabled and shows no figure while amounts are hidden', async () => {
    const { container, onChange } = show({ initial: 1800 });
    await userEvent.click(screen.getByText('hide'));
    for (const option of screen.getAllByRole('radio')) {
      expect(option).toBeDisabled();
    }
    const input = screen.getByLabelText('Monthly expenses');
    expect(input).toBeDisabled();
    expect(input).toHaveValue(null);
    expect(container.textContent?.replace(/12-month|3-month/g, '')).not.toMatch(
      /\d/
    );
    expect(onChange).not.toHaveBeenCalled();
  });
});

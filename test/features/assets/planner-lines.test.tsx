// @vitest-environment jsdom
import {
  expensesReason,
  PlannerLines,
  type ExpensesReasonInput,
  type PlannerLinesProps,
  type PlannerLineValues,
} from '@/features/assets/components/planner-lines';
import { computeSalaryPlan } from '@/features/assets/lib/salary-plan';
import {
  AmountVisibilityProvider,
  useAmountVisibility,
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
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(cleanup);

const baseValues: PlannerLineValues = {
  titheEnabled: true,
  tithePctInput: 10,
  allowanceEnabled: false,
  allowancePctInput: 7,
  expenseBufferPct: 0,
  insurancePct: 5,
};

const baseReason: ExpensesReasonInput = {
  chosen: 'avg12',
  effective: 'avg12',
  monthsWithSpend: 3,
  trend: { direction: 'steady' },
  hasExpenses: true,
};

function Hide() {
  const { hideAmounts } = useAmountVisibility();
  return (
    <button type="button" onClick={hideAmounts}>
      hide
    </button>
  );
}

type Options = Partial<Omit<PlannerLinesProps, 'values' | 'plan'>> & {
  values?: Partial<PlannerLineValues>;
  savings?: number;
};

function Harness({
  values: overrides,
  savings = 100000,
  onChange,
  ...props
}: Options) {
  const [values, setValues] = useState({ ...baseValues, ...overrides });
  const plan = computeSalaryPlan({
    salary: 6000,
    employeeCpfMonthly: 1200,
    expenses: 2000,
    emergencyMonths: 3,
    warChestMonths: 9,
    ...values,
    insurancePctInput: values.insurancePct,
    currentSavings: savings,
    currentBonds: 0,
  });
  return (
    <PlannerLines
      premiumsPct={null}
      expensesReason={baseReason}
      expensesPanel={<p>expenses panel</p>}
      household={null}
      remaining={0}
      {...props}
      plan={plan}
      values={values}
      onChange={(patch) => {
        onChange?.(patch);
        setValues((current) => ({ ...current, ...patch }));
      }}
    />
  );
}

function show(options: Options = {}) {
  return render(
    <AmountVisibilityProvider>
      <Hide />
      <Harness {...options} />
    </AmountVisibilityProvider>
  );
}

const row = (name: string) =>
  screen.getByRole('button', { name: new RegExp(`^${name}`) });
const addButton = () => screen.queryByRole('button', { name: 'Add a line' });

describe('expensesReason', () => {
  const reason = (patch: Partial<ExpensesReasonInput>) =>
    expensesReason({ ...baseReason, ...patch }, String);

  it('names the basis', () => {
    expect(reason({})).toBe('12-month average');
    expect(reason({ chosen: 'avg3', effective: 'avg3' })).toBe(
      '3-month average'
    );
    expect(reason({ chosen: 'own', effective: 'own' })).toBe('Your own figure');
    expect(reason({ hasExpenses: false, monthsWithSpend: 0 })).toBe(
      'No expenses recorded yet'
    );
  });

  it('adds a trend that is not steady', () => {
    expect(reason({ trend: { direction: 'down', pct: 8 } })).toBe(
      '12-month average; last 3 months 8% lower'
    );
    expect(reason({ trend: { direction: 'up', pct: 6 } })).toBe(
      '12-month average; last 3 months 6% higher'
    );
    expect(
      reason({
        chosen: 'avg3',
        effective: 'avg3',
        trend: { direction: 'down', pct: 9 },
      })
    ).toBe('3-month average; 9% lower than your 12-month average');
  });

  it('shows no trend across an empty month', () => {
    const trend = { direction: 'down', pct: 30 } as const;
    expect(reason({ monthsWithSpend: 2, trend })).toBe('12-month average');
    expect(reason({ chosen: 'avg3', monthsWithSpend: 1, trend })).toBe(
      '12-month average: 2 of the last 3 months have no expenses.'
    );
  });

  it('masks its figures', () => {
    const masked = expensesReason(
      { ...baseReason, trend: { direction: 'up', pct: 6 } },
      () => 'x'
    );
    expect(masked).toBe('12-month average; last 3 months x% higher');
  });
});

describe('PlannerLines', () => {
  it('lists the lines in order, with savings and investing not openable', () => {
    show({
      values: { expenseBufferPct: 10, allowanceEnabled: true },
      household: { state: 'ready', panel: <p>household panel</p> },
    });
    const items = screen.getAllByRole('listitem').map((li) => li.textContent);
    [
      'Expenses',
      'Buffer',
      'Insurance',
      'Tithe',
      'Allowance',
      'Household',
      'Savings',
      'Investing',
    ].forEach((name, index) => expect(items[index]).toMatch(`${name}`));
    expect(items).toHaveLength(8);
    expect(screen.queryByRole('button', { name: /^Savings/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Investing/ })).toBeNull();
    expect(addButton()).toBeNull();
  });

  it('opens one row at a time by keyboard and keeps focus on it', async () => {
    const user = userEvent.setup();
    show();
    row('Expenses').focus();
    await user.keyboard('{Enter}');
    expect(row('Expenses')).toHaveAttribute('aria-expanded', 'true');
    expect(row('Expenses')).toHaveFocus();
    expect(screen.getByText('expenses panel')).toBeVisible();
    expect(row('Expenses')).toHaveAccessibleName(
      /Expenses 12-month average \$2,000\.00/
    );

    await user.click(row('Insurance'));
    expect(row('Expenses')).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('expenses panel')).toBeNull();
    expect(
      screen.getByText('Premiums paid from MediSave do not appear in expenses.')
    ).toBeVisible();
    await user.keyboard(' ');
    expect(row('Insurance')).toHaveAttribute('aria-expanded', 'false');
  });

  it('clamps percentages and keeps an open row at 0', async () => {
    const onChange = vi.fn();
    show({ onChange, values: { expenseBufferPct: 10 } });
    await userEvent.click(row('Tithe'));
    const tithe = screen.getByLabelText('Tithe (% of take-home)');
    fireEvent.change(tithe, { target: { value: '101' } });
    expect(onChange).toHaveBeenLastCalledWith({ tithePctInput: 100 });
    expect(tithe).toHaveValue(100);

    await userEvent.click(row('Buffer'));
    const buffer = screen.getByLabelText('Buffer (% of expenses)');
    fireEvent.change(buffer, { target: { value: '-5' } });
    expect(onChange).toHaveBeenLastCalledWith({ expenseBufferPct: 0 });
    fireEvent.change(buffer, { target: { value: '' } });
    expect(row('Buffer')).toHaveAttribute('aria-expanded', 'true');
  });

  it.each([
    ['Buffer', { expenseBufferPct: 10 }, { expenseBufferPct: 0 }],
    ['Tithe', {}, { titheEnabled: false }],
    ['Allowance', { allowanceEnabled: true }, { allowanceEnabled: false }],
  ])(
    'removes %s and returns focus to Add a line',
    async (name, values, patch) => {
      const onChange = vi.fn();
      show({ onChange, values });
      await userEvent.click(row(name));
      await userEvent.click(
        screen.getByRole('button', { name: 'Remove this line' })
      );
      expect(onChange).toHaveBeenLastCalledWith(patch);
      expect(
        screen.queryByRole('button', { name: new RegExp(`^${name}`) })
      ).toBeNull();
      expect(addButton()).toHaveFocus();
    }
  );

  it.each([
    ['Buffer', 'Buffer (% of expenses)', { expenseBufferPct: 5 }, 5],
    ['Tithe', 'Tithe (% of take-home)', { titheEnabled: true }, 10],
    ['Allowance', 'Allowance (% of take-home)', { allowanceEnabled: true }, 7],
  ])('adds %s with its input focused', async (name, label, patch, saved) => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    show({ onChange, values: { titheEnabled: false } });
    addButton()!.focus();
    await user.keyboard('{Enter}');
    await user.click(await screen.findByRole('menuitem', { name }));
    expect(onChange).toHaveBeenLastCalledWith(patch);
    const input = screen.getByLabelText(label);
    expect(input).toHaveValue(saved);
    await waitFor(() => expect(input).toHaveFocus());
  });

  it('moves focus to Add a line when an open buffer at 0 is closed', async () => {
    const user = userEvent.setup();
    show({ values: { expenseBufferPct: 10 } });
    await user.click(row('Buffer'));
    fireEvent.change(screen.getByLabelText('Buffer (% of expenses)'), {
      target: { value: '0' },
    });
    row('Buffer').focus();
    await user.keyboard('{Enter}');

    expect(
      screen.queryByRole('button', { name: /^Buffer/ })
    ).not.toBeInTheDocument();
    expect(addButton()).toHaveFocus();
  });

  it('focuses the input when the last missing line is added', async () => {
    show({ values: { expenseBufferPct: 10 } });
    await userEvent.click(addButton()!);
    await userEvent.click(
      await screen.findByRole('menuitem', { name: 'Allowance' })
    );
    expect(addButton()).toBeNull();
    await waitFor(() =>
      expect(screen.getByLabelText('Allowance (% of take-home)')).toHaveFocus()
    );
  });

  it('sets insurance to the premiums average in one tap', async () => {
    const onChange = vi.fn();
    show({ onChange, premiumsPct: 4.23 });
    expect(row('Insurance')).toHaveTextContent(
      '5% of take-home; premiums average 4.2%'
    );
    await userEvent.click(row('Insurance'));
    await userEvent.click(screen.getByRole('button', { name: 'Use 4.2%' }));
    expect(onChange).toHaveBeenCalledWith({ insurancePct: 4.2 });
    expect(screen.getByLabelText('Insurance (% of take-home)')).toHaveFocus();
    expect(screen.queryByRole('button', { name: /^Use / })).toBeNull();
  });

  it('offers no premiums average when unknown', async () => {
    show();
    await userEvent.click(row('Insurance'));
    expect(screen.queryByRole('button', { name: /^Use / })).toBeNull();
    expect(row('Insurance')).not.toHaveTextContent('premiums');
  });

  it.each([
    [0, 100000, 'Safety funds are covered'],
    [9000, 0, 'A ninth of the $9,000.00 still missing'],
    [90000, 0, 'All that is left, towards $90,000.00 missing'],
  ])('explains savings with %s missing', (remaining, savings, text) => {
    show({ remaining, savings: remaining === 9000 ? 15000 : savings });
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it('says when nothing is left for savings', () => {
    show({
      remaining: 24000,
      savings: 0,
      values: { tithePctInput: 100 },
    });
    expect(
      screen.getByText('Nothing left after the lines above')
    ).toBeInTheDocument();
  });

  it('says Edit or Done on each openable row, inside its one button', async () => {
    show({
      values: { expenseBufferPct: 10, allowanceEnabled: true },
      household: { state: 'ready', panel: <p>household panel</p> },
    });
    const words = [
      ['Expenses', 'Edit', 'Done'],
      ['Buffer', 'Edit', 'Done'],
      ['Insurance', 'Edit', 'Done'],
      ['Tithe', 'Edit', 'Done'],
      ['Allowance', 'Edit', 'Done'],
      ['Household', 'Details', 'Hide'],
    ];
    for (const [name, closed, opened] of words) {
      const button = row(name);
      expect(button.closest('li')!.querySelectorAll('button')).toHaveLength(1);
      expect(button).not.toHaveAttribute('aria-label');
      expect(button).toHaveAttribute('aria-expanded', 'false');
      expect(button).toHaveAccessibleName(new RegExp(` ${closed}$`));
      await userEvent.click(button);
      expect(button).toHaveAttribute('aria-expanded', 'true');
      expect(button).toHaveAccessibleName(new RegExp(` ${opened}$`));
      await userEvent.click(button);
      expect(button).toHaveAccessibleName(new RegExp(` ${closed}$`));
    }
    for (const item of screen.getAllByRole('listitem').slice(-2)) {
      expect(item.querySelector('button')).toBeNull();
      expect(item).not.toHaveTextContent(/Edit|Done|Details|Hide/);
    }
  });

  it('keeps a locked household row with only an Unlock button', async () => {
    const onUnlock = vi.fn();
    show({ household: { state: 'locked', pending: false, onUnlock } });
    const unlock = screen.getByRole('button', { name: 'Unlock household' });
    expect(unlock).toHaveTextContent('Unlock');
    expect(unlock).not.toHaveAttribute('aria-expanded');
    const item = unlock.closest('li')!;
    expect(item).toHaveTextContent(
      'Household Shared goals and budgets are not included Locked'
    );
    expect(item.querySelectorAll('button')).toHaveLength(1);

    await userEvent.click(screen.getByText('hide'));
    expect(unlock).toBeEnabled();
    await userEvent.click(unlock);
    expect(onUnlock).toHaveBeenCalledOnce();
  });

  it('disables the button while unlocking', () => {
    show({ household: { state: 'locked', pending: true, onUnlock: vi.fn() } });
    const button = screen.getByRole('button', { name: 'Unlocking' });
    expect(button).toHaveAttribute('aria-disabled', 'true');
  });

  it('ignores a press while busy', async () => {
    const onRetry = vi.fn();
    show({ household: { state: 'failed', retrying: true, onRetry } });
    await userEvent.click(screen.getByRole('button', { name: 'Retrying' }));
    expect(onRetry).not.toHaveBeenCalled();
  });

  it('offers Retry when the household was not loaded', async () => {
    const onRetry = vi.fn();
    show({ household: { state: 'failed', retrying: false, onRetry } });
    const retry = screen.getByRole('button', { name: 'Retry' });
    expect(retry.closest('li')).toHaveTextContent(
      'Household Shared goals and budgets are not included Not loaded'
    );
    await userEvent.click(retry);
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('opens rows but shows no figure while amounts are hidden', async () => {
    const onChange = vi.fn();
    const { container } = show({
      onChange,
      premiumsPct: 4.2,
      values: { expenseBufferPct: 10 },
      remaining: 9000,
      expensesReason: {
        ...baseReason,
        trend: { direction: 'down', pct: 8 },
      },
    });
    await userEvent.click(screen.getByText('hide'));
    await userEvent.click(row('Insurance'));
    const input = screen.getByLabelText('Insurance (% of take-home)');
    expect(input).toBeDisabled();
    expect(input).toHaveValue(null);
    expect(screen.getByRole('button', { name: /^Use / })).toBeDisabled();
    expect(addButton()).toBeDisabled();
    // Basis names are wording, not figures from the plan.
    expect(
      container.textContent?.replace(/12-month|last 3 months/g, '')
    ).not.toMatch(/\d/);

    await userEvent.click(row('Tithe'));
    expect(
      screen.getByRole('button', { name: 'Remove this line' })
    ).toBeDisabled();
    expect(onChange).not.toHaveBeenCalled();
  });
});

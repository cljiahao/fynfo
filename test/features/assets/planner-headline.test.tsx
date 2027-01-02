// @vitest-environment jsdom
import {
  PlannerHeadline,
  type PlannerHeadlineProps,
} from '@/features/assets/components/planner-headline';
import {
  computeSalaryPlan,
  type SalaryPlanInput,
} from '@/features/assets/lib/salary-plan';
import {
  AmountVisibilityProvider,
  useAmountVisibility,
} from '@/features/privacy';
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(cleanup);

const now = new Date(2027, 0, 15);

function planFor(overrides: Partial<SalaryPlanInput> = {}) {
  return computeSalaryPlan({
    salary: 6000,
    employeeCpfMonthly: 1200,
    expenses: 2000,
    emergencyMonths: 3,
    warChestMonths: 9,
    titheEnabled: true,
    tithePctInput: 10,
    allowanceEnabled: false,
    allowancePctInput: 0,
    insurancePctInput: 5,
    currentSavings: 30000,
    currentBonds: 10000,
    ...overrides,
  });
}

function Hide() {
  const { hideAmounts } = useAmountVisibility();
  return (
    <button type="button" onClick={hideAmounts}>
      hide
    </button>
  );
}

function show(props: Partial<PlannerHeadlineProps> = {}) {
  return render(
    <AmountVisibilityProvider>
      <Hide />
      <PlannerHeadline
        plan={planFor()}
        hasSalary
        remaining={0}
        now={now}
        impact={null}
        impactMonths={12}
        saveError={{ isError: false, onRetry: vi.fn() }}
        {...props}
      />
    </AmountVisibilityProvider>
  );
}

describe('PlannerHeadline', () => {
  it('says when the figure is before household goals', () => {
    show({ beforeHousehold: true });
    expect(screen.getByRole('heading')).toHaveTextContent(
      'You can invest each month, before household goals'
    );
  });

  it('does not qualify the label without a figure', () => {
    show({ beforeHousehold: true, hasSalary: false });
    expect(screen.getByRole('heading').textContent).toBe(
      'You can invest each month'
    );
  });

  it('asks for a salary record and drops the household note', () => {
    show({ hasSalary: false, householdNote: <p>note</p> });
    expect(
      screen.getByRole('link', {
        name: 'Add a salary record to see what you can invest',
      })
    ).toHaveAttribute('href', expect.stringContaining('/'));
    expect(screen.queryByText('note')).toBeNull();
  });

  it('is the normal investing state when one fund is short but the total covers both', () => {
    const { container } = show({ householdNote: <p>note</p> });
    expect(screen.getByText('$2,080.00')).toBeInTheDocument();
    expect(container).toHaveTextContent('43% of your $4,800.00 take-home');
    expect(container).not.toHaveTextContent(/short|safety funds/);
    expect(screen.getByText('note')).toBeInTheDocument();
  });

  it('says what goes to safety funds and when they are full', () => {
    const { container } = show({
      plan: planFor({ currentSavings: 10000, currentBonds: 8000 }),
      remaining: 6000,
    });
    expect(container).toHaveTextContent(
      '$666.67 a month goes to your safety funds first'
    );
    expect(container).toHaveTextContent(
      'Keep setting that aside and they are full in about 9 months (Oct 2027).'
    );
    expect(container).toHaveTextContent('take-home');
  });

  it('counts 9 months despite float noise', () => {
    const { container } = show({
      plan: { ...planFor(), savingsAmt: 4800 * (3000 / 9 / 4800) },
      remaining: 3000,
    });
    expect(container).toHaveTextContent('about 9 months');
  });

  it('shows $0 when the safety funds take all that is spare', () => {
    const { container } = show({
      plan: planFor({ expenses: 3600, currentSavings: 0, currentBonds: 0 }),
      remaining: 24000,
    });
    expect(screen.getByText('$0')).toBeInTheDocument();
    expect(container).toHaveTextContent(
      'All $480.00 spare goes to your safety funds first'
    );
    expect(container).not.toHaveTextContent('take-home');
  });

  it('says nothing is left when the lines use up take-home', () => {
    const { container } = show({
      plan: planFor({ expenses: 4080, currentSavings: 0, currentBonds: 0 }),
      remaining: 24000,
    });
    expect(screen.getByText('$0')).toBeInTheDocument();
    expect(container).toHaveTextContent(
      'Nothing is left for your safety funds after the lines below.'
    );
    expect(container).not.toHaveTextContent('Keep setting');
  });

  it('warns when over take-home, ahead of the safety states', () => {
    show({
      plan: planFor({ expenses: 5000, currentSavings: 0, currentBonds: 0 }),
      remaining: 24000,
      impact: { projectedSavings: 0, monthsCovered: 1.5, emergencyMonths: 3 },
    });
    expect(
      screen.getByText('Nothing to invest this month')
    ).toBeInTheDocument();
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('$920.00 a month over your take-home');
    expect(alert).toHaveTextContent(
      'Savings and investment are 0. Over 12 months this leaves 1.5 of 3 months of emergency fund.'
    );
  });

  it('says drawn from savings when the household takes part of it', () => {
    show({
      plan: planFor({ householdMonthlyDeduction: 3000 }),
      impact: { projectedSavings: 0, monthsCovered: 1, emergencyMonths: 3 },
    });
    expect(screen.getByRole('alert')).toHaveTextContent('drawn from savings');
  });

  it('offers a retry after a failed save', async () => {
    const onRetry = vi.fn();
    show({ saveError: { isError: true, onRetry } });
    expect(screen.getByRole('alert')).toHaveTextContent('Could not save');
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('does not let the wording give away a one-month count', async () => {
    const plan = planFor({ currentSavings: 10000, currentBonds: 8000 });
    const { container } = show({ plan, remaining: plan.savingsAmt });
    expect(container).toHaveTextContent('about 1 month (');
    await userEvent.click(screen.getByText('hide'));
    expect(container).toHaveTextContent(/about \S+ months \(/);
  });

  it('leaves no figure while amounts are hidden', async () => {
    const { container } = show({
      plan: planFor({ currentSavings: 10000, currentBonds: 8000 }),
      remaining: 6000,
      saveError: { isError: true, onRetry: vi.fn() },
    });
    await userEvent.click(screen.getByText('hide'));
    expect(container.textContent).not.toMatch(/\d|Oct/);
    expect(container).toHaveTextContent('goes to your safety funds first');
    expect(screen.getByRole('button', { name: 'Retry' })).toBeDisabled();
  });
});

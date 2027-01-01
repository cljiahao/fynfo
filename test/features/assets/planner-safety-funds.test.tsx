// @vitest-environment jsdom
import {
  PlannerSafetyFunds,
  type PlannerSafetyFundsProps,
} from '@/features/assets/components/planner-safety-funds';
import {
  AmountVisibilityProvider,
  useAmountVisibility,
} from '@/features/privacy';
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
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

function show(props: Partial<PlannerSafetyFundsProps> = {}) {
  return render(
    <AmountVisibilityProvider>
      <Hide />
      <PlannerSafetyFunds
        savings={30000}
        bonds={10000}
        emergencyTarget={6000}
        warChestTarget={18000}
        emergencyMonths={3}
        warChestMonths={9}
        onChange={vi.fn()}
        snapshotMonthLabel="Dec 2026"
        {...props}
      />
    </AmountVisibilityProvider>
  );
}

describe('PlannerSafetyFunds', () => {
  it('shows unclipped balances, months and the source snapshot', () => {
    const { container } = show();
    expect(container).toHaveTextContent('$30,000.00 of $6,000.00');
    expect(container).toHaveTextContent('3 months of expenses');
    expect(container).toHaveTextContent(
      'Balances from your Dec 2026 snapshot: savings (emergency fund), bonds (war chest).'
    );
    expect(
      screen.getByRole('progressbar', { name: 'War chest' })
    ).toHaveAttribute('aria-valuenow', '56');
  });

  it.each([
    [
      30000,
      10000,
      'Move $8,000.00 from savings to bonds to fill the war chest.',
    ],
    [
      1000,
      30000,
      'Move $5,000.00 from bonds to savings to fill the emergency fund.',
    ],
    [
      10000,
      8000,
      'Move $4,000.00 from savings to bonds. $6,000.00 more is still needed, and that is what the plan sets aside.',
    ],
    [
      1000,
      20000,
      'Move $2,000.00 from bonds to savings. $3,000.00 more is still needed, and that is what the plan sets aside.',
    ],
  ])('with %s saved and %s in bonds', (savings, bonds, text) => {
    show({ savings, bonds });
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it('has no move without a snapshot', () => {
    const { container } = show({
      savings: 0,
      bonds: 0,
      snapshotMonthLabel: null,
    });
    expect(container).toHaveTextContent('Add a snapshot to track these.');
    expect(container).not.toHaveTextContent('Move');
  });

  it('reports months edits', () => {
    const onChange = vi.fn();
    show({ onChange });
    fireEvent.change(screen.getByLabelText('Emergency fund months'), {
      target: { value: '6' },
    });
    fireEvent.change(screen.getByLabelText('War chest months'), {
      target: { value: '' },
    });
    expect(onChange.mock.calls).toEqual([
      [{ emergencyMonths: 6 }],
      [{ warChestMonths: 0 }],
    ]);
  });

  it('leaves no figure while amounts are hidden', async () => {
    const { container } = show();
    await userEvent.click(screen.getByText('hide'));
    expect(container.textContent).not.toMatch(/\d/);
    for (const bar of screen.getAllByRole('progressbar')) {
      expect(bar).not.toHaveAttribute('aria-valuenow');
      expect(bar.querySelector('rect')).toBeNull();
    }
    for (const input of screen.getAllByRole('spinbutton')) {
      expect(input).toBeDisabled();
      expect(input).toHaveValue(null);
    }
  });
});

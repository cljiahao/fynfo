// @vitest-environment jsdom
import { PlannerSplitBar } from '@/features/assets/components/planner-split-bar';
import {
  AmountVisibilityProvider,
  useAmountVisibility,
} from '@/features/privacy';
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';

afterEach(cleanup);

function Hide() {
  const { hideAmounts } = useAmountVisibility();
  return (
    <button type="button" onClick={hideAmounts}>
      hide
    </button>
  );
}

const line = (label: string, amount: number) => ({
  key: label,
  label,
  amount,
  color: 'var(--cat-1)',
});

function show(net: number, lines: ReturnType<typeof line>[]) {
  return render(
    <AmountVisibilityProvider>
      <Hide />
      <PlannerSplitBar net={net} lines={lines} />
    </AmountVisibilityProvider>
  );
}

const widths = (container: HTMLElement) =>
  [...container.querySelectorAll('rect')].map((rect) =>
    rect.getAttribute('width')
  );

describe('PlannerSplitBar', () => {
  it('draws a segment for each line with an amount', () => {
    const { container } = show(1000, [
      line('Expenses', 500),
      line('Buffer', 0),
      line('Investing', 250),
    ]);
    expect(widths(container)).toEqual(['50%', '25%']);
    expect(screen.getByRole('img')).toHaveAccessibleName(
      'Take-home split: Expenses 50%, Investing 25%'
    );
  });

  it('keeps every part visible when over take-home', () => {
    const { container } = show(1000, [
      line('Expenses', 1500),
      line('Insurance', 500),
    ]);
    expect(widths(container)).toEqual(['75%', '25%']);
    expect(screen.getByRole('img')).toHaveAccessibleName(
      'Take-home split: Expenses 150%, Insurance 50%'
    );
  });

  it('is a plain track while amounts are hidden', async () => {
    const { container } = show(1000, [line('Expenses', 500)]);
    await userEvent.click(screen.getByText('hide'));
    expect(screen.getByRole('img')).toHaveAccessibleName(
      'Take-home split hidden'
    );
    expect(widths(container)).toEqual([]);
  });
});

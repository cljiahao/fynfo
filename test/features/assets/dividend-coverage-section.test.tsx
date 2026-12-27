// @vitest-environment jsdom
import { DividendCoverageSection } from '@/features/assets/components/dividend-coverage-section';
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

afterEach(cleanup);

const money = (v: number) => `$${Math.round(v)}`;

function renderSection(ttmMonthlyAvg: number | null, cost = 2000) {
  render(
    <DividendCoverageSection
      ttmMonthlyAvg={ttmMonthlyAvg}
      monthlyLivingCost={cost}
      money={money}
    />
  );
}

const states = () =>
  screen
    .getAllByRole('listitem')
    .map((li) => `${li.textContent}:${li.getAttribute('data-state')}`);

describe('DividendCoverageSection', () => {
  it('shows a log-dividends hint instead of milestones with zero dividends', () => {
    renderSection(0);
    expect(
      screen.getByText(/No dividends logged in the last 12 months/)
    ).toBeTruthy();
    expect(
      screen.getByRole('link', { name: 'Log dividends' }).getAttribute('href')
    ).toBe('/dashboard/wealth?view=dividends');
    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
    expect(screen.queryByText(/0%/)).toBeNull();
    expect(screen.queryByText(/Estimates from your logged/)).toBeNull();
  });

  it('renders nothing when the average is unknown', () => {
    renderSection(null);
    expect(screen.queryByTestId('dividend-coverage')).toBeNull();
  });

  it('marks reached milestones and hides the allowance below the threshold', () => {
    renderSection(300);
    expect(states()).toEqual([
      '10% reached:reached',
      '25% next:next',
      '50%:pending',
      '100%:pending',
    ]);
    expect(screen.getByText(/Dividends cover 15% of living cost/)).toBeTruthy();
    expect(screen.queryByText(/You may spend/)).toBeNull();
  });

  it('shows the allowance at or above the threshold', () => {
    renderSection(600);
    expect(states()[1]).toBe('25% reached:reached');
    expect(
      screen.getByText(
        /spend up to \$300 a month from dividends; the rest \(\$300\)/
      )
    ).toBeTruthy();
  });

  it('shows all milestones reached at 100% and above with no gap', () => {
    renderSection(2500);
    expect(states().every((s) => s.endsWith(':reached'))).toBe(true);
    expect(screen.getByText('Dividends cover your living cost.')).toBeTruthy();
    expect(screen.queryByText(/more dividends a year/)).toBeNull();
  });

  // eslint-disable-next-line local/no-duplicate-tests -- audit 250 §Known duplicate: repeats 'renders nothing when the average is unknown'; kept until the owner decides
  it('renders nothing when dividends cannot be valued', () => {
    renderSection(null);
    expect(screen.queryByTestId('dividend-coverage')).toBeNull();
  });

  it('renders nothing when living cost is not positive', () => {
    renderSection(500, 0);
    expect(screen.queryByTestId('dividend-coverage')).toBeNull();
  });
});

describe('DividendCoverageSection saved settings', () => {
  it('applies the saved threshold and share', () => {
    render(
      <DividendCoverageSection
        ttmMonthlyAvg={600}
        monthlyLivingCost={2000}
        money={money}
        thresholdPct={20}
        sharePct={100}
      />
    );
    expect(screen.getByText(/spend up to \$600 a month/)).toBeTruthy();
  });

  it('hides the allowance when coverage is under a raised threshold', () => {
    render(
      <DividendCoverageSection
        ttmMonthlyAvg={600}
        monthlyLivingCost={2000}
        money={money}
        thresholdPct={40}
        sharePct={50}
      />
    );
    expect(screen.queryByText(/You may spend/)).toBeNull();
  });
});

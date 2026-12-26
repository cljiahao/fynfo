// @vitest-environment jsdom
import { TakeHomeChart } from '@/features/overview/components/take-home-chart-content';
import {
  AmountVisibilityProvider,
  useAmountVisibility,
} from '@/features/privacy';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { salaryRow } from '../../helpers/salary-fixture';

const chart = vi.hoisted(() => ({
  data: [] as { month: string }[],
  hovered: '2026-10',
}));
vi.mock('@/lib/recharts', () => {
  const Empty = () => null;
  return {
    CHART_AXIS_TICK_PROPS: {},
    Bar: Empty,
    BarChart: ({
      data,
      children,
    }: {
      data: { month: string }[];
      children: ReactNode;
    }) => {
      chart.data = data;
      return <div data-testid="bars">{children}</div>;
    },
    ResponsiveContainer: ({ children }: { children: ReactNode }) => children,
    Tooltip: ({
      filterNull,
      content,
    }: {
      filterNull?: boolean;
      content: (props: { active: boolean; label: string }) => ReactNode;
    }) => (
      // Recharts drops an all-null month from the tooltip unless told not to.
      <div data-testid="tooltip" data-filter-null={String(filterNull)}>
        {content({ active: true, label: chart.hovered })}
      </div>
    ),
    XAxis: Empty,
    YAxis: Empty,
  };
});

beforeEach(() => {
  chart.data = [];
  chart.hovered = '2026-10';
  localStorage.clear();
  sessionStorage.clear();
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-15T00:00:00Z'));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const spent = (date: string, amount: number) => ({
  id: date,
  date,
  amount,
  item: 'Item',
  info: '',
  type: 'other' as const,
  splitType: 'self' as const,
  splits: [],
});

function Toggle() {
  const { hideAmounts } = useAmountVisibility();
  return <button onClick={hideAmounts}>Hide amounts</button>;
}

function renderChart(props: Partial<Parameters<typeof TakeHomeChart>[0]> = {}) {
  return render(
    <AmountVisibilityProvider>
      <Toggle />
      <TakeHomeChart
        salary={[salaryRow('2026-10', 5000, 0), salaryRow('2026-11', 5000, 0)]}
        expenses={[spent('2026-11-03', 1000)]}
        salaryState="ready"
        expensesState="ready"
        retrySalary={() => {}}
        retryExpenses={() => {}}
        {...props}
      />
    </AmountVisibilityProvider>
  );
}

it('totals complete months and draws no bars for the others', () => {
  renderChart();
  expect(screen.getByText('Saved')).toBeTruthy();
  expect(screen.getByText('$3,000')).toBeTruthy();
  expect(screen.getByText('1 of 12 months recorded')).toBeTruthy();
  expect(chart.data).toContainEqual({
    month: '2026-10',
    takeHome: null,
    spending: null,
  });
  expect(chart.data).toContainEqual({
    month: '2026-11',
    takeHome: 4000,
    spending: 1000,
  });
});

it('says what an incomplete month is missing', () => {
  renderChart();
  const tooltip = screen.getByTestId('tooltip');
  expect(tooltip.dataset.filterNull).toBe('false');
  expect(tooltip.textContent).toBe('Oct 2026Not recordedMissing spending');
});

it('counts insurance in the spending bar and names it in the tooltip', () => {
  chart.hovered = '2026-11';
  renderChart({
    expenses: [
      spent('2026-11-03', 1000),
      { ...spent('2026-11-04', 300), type: 'insurance' },
    ],
  });
  expect(chart.data).toContainEqual({
    month: '2026-11',
    takeHome: 4000,
    spending: 1300,
  });
  expect(screen.getByTestId('tooltip').textContent).toBe(
    'Nov 2026Take-home$4,000Spending$1,300of which insurance$300Saved$2,700'
  );
});

it('says an overspent month is overspent in its tooltip', () => {
  chart.hovered = '2026-11';
  renderChart({ expenses: [spent('2026-11-03', 4500)] });
  expect(screen.getByTestId('tooltip').textContent).toBe(
    'Nov 2026Take-home$4,000Spending$4,500Overspent$500'
  );
});

it('does not call a salary missing when only its CPF is unknown', () => {
  // A month under the CPF threshold trims the earlier bonus by more than rounding.
  chart.hovered = '2026-02';
  renderChart({
    salary: [
      salaryRow('2026-01', 6000, 100000),
      salaryRow('2026-02', 500, 0),
      salaryRow('2026-03', 6000, 0),
    ],
    expenses: [spent('2026-02-03', 10), spent('2026-03-03', 10)],
  });
  expect(screen.getByTestId('tooltip').textContent).toBe(
    'Feb 2026Not recordedCPF can’t be worked out'
  );
});

it('takes the window from the Singapore month, not the UTC one', () => {
  vi.setSystemTime(new Date('2026-11-30T17:00:00Z'));
  renderChart();
  expect(chart.data.at(-1)?.month).toBe('2026-11');
});

it('calls a negative total overspent', () => {
  renderChart({ expenses: [spent('2026-11-03', 4500)] });
  expect(screen.getByText('Overspent')).toBeTruthy();
  expect(screen.getByText('$500')).toBeTruthy();
});

it('shows one sentence and no chart without a complete month', () => {
  renderChart({ expenses: [] });
  expect(
    screen.getByText('Record salary and expenses for a month to compare them.')
  ).toBeTruthy();
  expect(screen.queryByTestId('bars')).toBeNull();
  expect(screen.queryByText(/months recorded/)).toBeNull();
});

it('renders no chart or figure while amounts are hidden', () => {
  renderChart();
  fireEvent.click(screen.getByRole('button', { name: 'Hide amounts' }));
  expect(screen.getByText('Show amounts to view this chart.')).toBeTruthy();
  expect(screen.queryByTestId('bars')).toBeNull();
  expect(screen.queryByText(/\$\d/)).toBeNull();
});

it('retries only the read that has nothing to show', () => {
  const retrySalary = vi.fn();
  const retryExpenses = vi.fn();
  renderChart({
    salary: undefined,
    salaryState: 'error',
    retrySalary,
    retryExpenses,
  });
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(retrySalary).toHaveBeenCalledOnce();
  expect(retryExpenses).not.toHaveBeenCalled();
});

it('holds its place while a read is pending', () => {
  renderChart({ expenses: undefined, expensesState: 'loading' });
  expect(
    screen.getByRole('status', { name: 'Loading take-home vs spending' })
  ).toBeTruthy();
});

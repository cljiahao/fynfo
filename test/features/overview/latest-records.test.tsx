// @vitest-environment jsdom
import { PageViews } from '@/components/widgets/page-views';
import { LatestRecords } from '@/features/overview/components/latest-records';
import {
  AmountVisibilityProvider,
  useAmountVisibility,
} from '@/features/privacy';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { salaryRow } from '../../helpers/salary-fixture';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it('shows newest recorded periods regardless of order, using the Singapore month boundary', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-09-30T16:01:00Z'));
  render(
    <LatestRecords
      snapshots={[
        { id: '2026-09', entries: [] },
        { id: '2026-01', entries: [] },
      ]}
      salary={[salaryRow('2026-10', 100, 0), salaryRow('2026-08', 100, 0)]}
      expenses={['2026-09-23', '2026-09-01'].map((date) => ({
        id: date,
        date,
        amount: 1,
        item: 'Item',
        info: '',
        type: 'other',
        splitType: 'self',
        splits: [],
      }))}
      assetsState="ready"
      salaryState="ready"
      expensesState="ready"
      retryAssets={() => {}}
      retrySalary={() => {}}
      retryExpenses={() => {}}
    />
  );
  expect(screen.queryByText(/Latest:/)).toBeNull();
  expect(screen.queryByText('Earlier than this month')).toBeNull();
  expect(
    screen
      .getByRole('link', { name: 'Spending this month' })
      .getAttribute('href')
  ).toBe('/dashboard/spending');
});

it('shows change lines and opens details on tap', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-10-15T00:00:00Z'));
  render(
    <LatestRecords
      snapshots={[
        {
          id: '2026-09',
          entries: [{ category: 'savings', account: 'A', amount: 1000 }],
        },
        {
          id: '2026-10',
          entries: [
            { category: 'savings', account: 'A', amount: 1000 },
            { category: 'stocks', account: 'B', amount: 500 },
          ],
        },
      ]}
      salary={[
        salaryRow('2025-10', 4000, 0),
        salaryRow('2026-04', 4400, 1000),
        salaryRow('2026-10', 4400, 0),
      ]}
      expenses={[
        {
          id: 'p',
          date: '2026-09-02',
          amount: 600,
          item: 'x',
          info: '',
          type: 'food_drink',
          splitType: 'self',
          splits: [],
        },
        {
          id: 'c',
          date: '2026-10-02',
          amount: 900,
          item: 'x',
          info: '',
          type: 'food_drink',
          splitType: 'self',
          splits: [],
        },
      ]}
      assetsState="ready"
      salaryState="ready"
      expensesState="ready"
      retryAssets={() => {}}
      retrySalary={() => {}}
      retryExpenses={() => {}}
    />
  );
  expect(screen.getByText(/▲ \$500 since last snapshot/)).toBeTruthy();
  expect(screen.getByText('▲ 10% vs a year ago')).toBeTruthy();
  expect(screen.getByText(/▲ \$300 vs 12-month average/)).toBeTruthy();
  expect(screen.getByText(/▲ \$500 since last snapshot/).className).toContain(
    'text-gain'
  );
  expect(screen.getByText('▲ 10% vs a year ago').className).toContain(
    'text-gain'
  );
  expect(screen.getByText(/▲ \$300 vs 12-month average/).className).toContain(
    'text-loss'
  );
  fireEvent.click(screen.getByRole('button', { name: 'Salary details' }));
  expect(screen.getByText('Last raise')).toBeTruthy();
  expect(screen.getByText('+10% · Apr 2026')).toBeTruthy();
  expect(screen.getByText(/\$1,000 · Apr 2026/)).toBeTruthy();
});
it('distinguishes pending, failed and empty reads without exposing stale dates', () => {
  const retry = vi.fn();
  render(
    <LatestRecords
      assetsState="loading"
      salaryState="ready"
      expensesState="error"
      expenses={[
        {
          id: 'old',
          date: '2026-01-01',
          amount: 1,
          item: 'Item',
          info: '',
          type: 'other',
          splitType: 'self',
          splits: [],
        },
      ]}
      retryAssets={() => {}}
      retrySalary={() => {}}
      retryExpenses={retry}
    />
  );
  expect(screen.getByRole('status', { name: 'Loading assets' })).toBeTruthy();
  expect(screen.getAllByText('No records yet')).toHaveLength(1);
  expect(screen.getByText('Couldn’t load expenses')).toBeTruthy();
  expect(screen.queryByText(/Jan 2026/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(retry).toHaveBeenCalledOnce();
});

it('keeps a draft when switching tasks and exposes only the selected region', () => {
  render(
    <PageViews
      label="Test views"
      views={[
        {
          id: 'entry',
          label: 'Entry',
          content: <input aria-label="Draft" defaultValue="" />,
        },
        { id: 'review', label: 'Review', content: <p>Review content</p> },
      ]}
    />
  );
  fireEvent.change(screen.getByRole('textbox', { name: 'Draft' }), {
    target: { value: 'Unsaved' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Review' }));
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(screen.getAllByRole('region')).toHaveLength(1);
  expect(
    within(screen.getByRole('region', { name: 'Review' })).getByText(
      'Review content'
    )
  ).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Entry' }));
  expect((screen.getByRole('textbox') as HTMLInputElement).value).toBe(
    'Unsaved'
  );
  expect(
    screen.getByRole('button', { name: 'Entry' }).getAttribute('aria-pressed')
  ).toBe('true');
});

function HideAmounts() {
  const { hideAmounts } = useAmountVisibility();
  return <button onClick={hideAmounts}>Hide</button>;
}

it('summarizes this Singapore month using personal shares and masks every monetary figure', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-09-30T16:01:00Z'));
  render(
    <AmountVisibilityProvider>
      <HideAmounts />
      <LatestRecords
        snapshots={[
          {
            id: '2026-10',
            entries: [
              { category: 'savings', account: 'Example', amount: 1234 },
            ],
          },
        ]}
        salary={[salaryRow('2026-10', 4567, 200)]}
        expenses={[
          {
            id: 'a',
            date: '2026-10-01',
            amount: 100,
            item: 'Example',
            info: '',
            type: 'other',
            splitType: 'shared',
            splits: [{ person: 'Other', amount: 40, settled: false }],
          },
          {
            id: 'b',
            date: '2026-09-30',
            amount: 900,
            item: 'Example',
            info: '',
            type: 'other',
            splitType: 'self',
            splits: [],
          },
        ]}
        assetsState="ready"
        salaryState="ready"
        expensesState="ready"
        retryAssets={() => {}}
        retrySalary={() => {}}
        retryExpenses={() => {}}
      />
    </AmountVisibilityProvider>
  );
  expect(screen.getByText('$1,234')).toBeTruthy();
  expect(screen.getByText('$4,567')).toBeTruthy();
  expect(screen.getByText('$60')).toBeTruthy();
  expect(screen.queryByText('Est. Annual')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Hide' }));
  expect(screen.queryByText(/\$[0-9]/)).toBeNull();
});

it('does not turn invalid shared allocations into a plausible spending amount', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-10-15T00:00:00Z'));
  render(
    <LatestRecords
      assetsState="ready"
      salaryState="ready"
      expensesState="ready"
      retryAssets={() => {}}
      retrySalary={() => {}}
      retryExpenses={() => {}}
      expenses={[
        {
          id: 'a',
          date: '2026-10-01',
          amount: 10,
          item: 'Example',
          info: '',
          type: 'other',
          splitType: 'shared',
          splits: [{ person: 'Other', amount: 20, settled: false }],
        },
      ]}
    />
  );
  expect(screen.getByText('Check shared splits')).toBeTruthy();
});

it('closes the details popover with Escape after hover or tap opened it', () => {
  render(
    <LatestRecords
      snapshots={[
        {
          id: '2026-10',
          entries: [{ category: 'savings', account: 'A', amount: 1000 }],
        },
      ]}
      assetsState="ready"
      salaryState="ready"
      expensesState="ready"
      retryAssets={() => {}}
      retrySalary={() => {}}
      retryExpenses={() => {}}
    />
  );
  const trigger = screen.getByRole('button', { name: 'Total Assets details' });
  fireEvent.pointerEnter(trigger, { pointerType: 'mouse' });
  expect(screen.getByText('Snapshot')).toBeTruthy();
  fireEvent.keyDown(document.activeElement ?? document.body, {
    key: 'Escape',
  });
  expect(screen.queryByText('Snapshot')).toBeNull();
  fireEvent.click(trigger);
  expect(screen.getByText('Snapshot')).toBeTruthy();
  fireEvent.keyDown(document.activeElement ?? document.body, {
    key: 'Escape',
  });
  expect(screen.queryByText('Snapshot')).toBeNull();
});

it('compares the headline spending with the average using the same figure', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-10-15T00:00:00Z'));
  const base = { item: 'x', info: '', type: 'other' as const };
  render(
    <LatestRecords
      assetsState="ready"
      salaryState="ready"
      expensesState="ready"
      retryAssets={() => {}}
      retrySalary={() => {}}
      retryExpenses={() => {}}
      expenses={[
        {
          ...base,
          id: 'p',
          date: '2026-09-02',
          amount: 100,
          splitType: 'self',
          splits: [],
        },
        {
          ...base,
          id: 'c',
          date: '2026-10-02',
          amount: 400,
          splitType: 'shared',
          splits: [{ person: 'Other', amount: 100, settled: false }],
        },
        {
          ...base,
          id: 'i',
          date: '2026-10-03',
          amount: 5000,
          type: 'insurance',
          splitType: 'self',
          splits: [],
        },
      ]}
    />
  );
  expect(screen.getByText('$300')).toBeTruthy();
  expect(screen.getByText(/▲ \$200 vs 12-month average/)).toBeTruthy();
});

it('keeps "No expenses this month" neutral when the 12-month average is above zero', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-10-15T00:00:00Z'));
  render(
    <LatestRecords
      snapshots={[]}
      salary={[]}
      expenses={[
        {
          id: 'e',
          date: '2026-09-02',
          amount: 100,
          item: 'Item',
          info: '',
          type: 'other',
          splitType: 'self',
          splits: [],
        },
      ]}
      assetsState="ready"
      salaryState="ready"
      expensesState="ready"
      retryAssets={() => {}}
      retrySalary={() => {}}
      retryExpenses={() => {}}
    />
  );
  expect(
    screen.getByText('No expenses this month').closest('.text-muted-foreground')
  ).not.toBeNull();
  expect(screen.queryByText(/12-month average/)).toBeNull();
});

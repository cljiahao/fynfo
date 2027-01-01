// @vitest-environment jsdom
import { SalaryPlanner } from '@/features/assets/components/salary-planner';
import { usePlannerValues } from '@/features/assets/hooks/use-planner-values';
import type { SnapshotData } from '@/features/assets/types';
import {
  AmountVisibilityProvider,
  useAmountVisibility,
} from '@/features/privacy';
import { formatSGD } from '@/lib/utils/currency';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@testing-library/jest-dom/vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { salaryRow } from '../../helpers/salary-fixture';

const api = vi.hoisted(() => ({
  getSalaryRecords: vi.fn(),
  getExpenses: vi.fn(),
  getPlannerSettings: vi.fn(),
  upsertPlannerSettings: vi.fn(),
  getHouseholdPlanInput: vi.fn(),
}));
vi.mock('@/features/salary/actions/salary-actions', () => api);
vi.mock('@/features/expenses/actions/expense-actions', () => api);
vi.mock('@/features/assets/actions/planner-actions', () => api);
vi.mock('@/features/household/actions/plan-actions', () => api);

const KEY = 'fynfo:planner-expenses-override';

const snapshot = (savings: number, bonds: number): SnapshotData => ({
  id: '2026-10',
  entries: [
    { category: 'savings', account: 'Bank', amount: savings },
    { category: 'bonds', account: 'Bonds', amount: bonds },
  ],
});

function spend(monthsAgo: number, amount: number) {
  const now = new Date();
  return {
    id: `e${monthsAgo}`,
    date: new Date(
      now.getFullYear(),
      now.getMonth() - monthsAgo,
      15
    ).toISOString(),
    type: 'food_drink',
    item: 'x',
    info: '',
    amount,
    splitType: 'self',
    splits: [],
  };
}

function Hide() {
  const { hideAmounts } = useAmountVisibility();
  return <button onClick={hideAmounts}>Hide amounts</button>;
}

const published = vi.fn<(amount: number | null) => void>();

function Headless({ data }: { data: SnapshotData }) {
  const values = usePlannerValues(data, true);
  const amount = values?.expenses ?? null;
  useEffect(() => published(amount), [amount]);
  return null;
}

function mount(data: SnapshotData = snapshot(0, 0)) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <AmountVisibilityProvider>
        <Hide />
        <SalaryPlanner snapshot={data} />
        <Headless data={data} />
      </AmountVisibilityProvider>
    </QueryClientProvider>
  );
}

const ready = () => screen.findByText('You can invest each month');
const row = (name: string) =>
  screen.getByRole('button', { name: new RegExp(`^${name}`) });

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem(KEY, '2000');
  api.getSalaryRecords.mockResolvedValue([salaryRow('2026-01', 6000, 0)]);
  api.getExpenses.mockResolvedValue([]);
  api.getPlannerSettings.mockResolvedValue({
    emergencyMonths: 3,
    warChestMonths: 9,
    titheEnabled: true,
    tithePct: 10,
    allowanceEnabled: false,
    allowancePct: 5,
  });
  api.getHouseholdPlanInput.mockResolvedValue(null);
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe('monthly plan screen', () => {
  it('invests while one fund covers the other, and says what to move', async () => {
    mount(snapshot(30000, 10000));
    await ready();

    expect(document.body).toHaveTextContent(formatSGD(2080));
    expect(document.body).not.toHaveTextContent(/short/i);
    expect(
      screen.getByText(
        `Move ${formatSGD(8000)} from savings to bonds to fill the war chest.`
      )
    ).toBeVisible();
  });

  it('gives the move hint and the Savings row the same remainder', async () => {
    mount(snapshot(10000, 8000));
    await ready();

    expect(
      screen.getByText(new RegExp(`\\${formatSGD(6000)} more is still needed`))
    ).toBeVisible();
    expect(document.body).toHaveTextContent(
      `A ninth of the ${formatSGD(6000)} still missing`
    );
    expect(document.body).toHaveTextContent('goes to your safety funds first');
    expect(document.body).toHaveTextContent('Balances from your Oct 2026');
  });

  it.each([
    ['4000', 'spare goes to your safety funds first'],
    ['5000', 'Nothing to invest this month'],
  ])('with expenses of %s says "%s"', async (expenses, wording) => {
    window.localStorage.setItem(KEY, expenses);
    mount();
    await ready();
    expect(document.body).toHaveTextContent(wording);
  });

  it('spells out what an over take-home plan costs the emergency fund', async () => {
    window.localStorage.setItem(KEY, '5000');
    mount(snapshot(30000, 0));
    await ready();

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Over 12 months this leaves 3.8 of 3 months of emergency fund.'
    );
  });

  it('says when the lines leave nothing for the safety funds', async () => {
    // Take-home 4,800 less 5% insurance and 10% tithe.
    window.localStorage.setItem(KEY, '4080');
    mount();
    await ready();

    expect(
      screen.getByText(
        'Nothing is left for your safety funds after the lines below.'
      )
    ).toBeVisible();
    expect(document.body).not.toHaveTextContent('Nothing to invest this month');
  });

  it('asks for a salary record and keeps the safety funds and what-if', async () => {
    api.getSalaryRecords.mockResolvedValue([]);
    mount();
    await ready();

    expect(
      screen.getByRole('link', {
        name: 'Add a salary record to see what you can invest',
      })
    ).toBeVisible();
    expect(screen.queryByRole('img', { name: /Take-home split/ })).toBeNull();
    expect(screen.queryByRole('list')).toBeNull();
    expect(screen.getByLabelText('War chest months')).toBeVisible();
    expect(
      screen.getByRole('button', { name: 'Try a what-if' })
    ).toHaveAttribute('aria-expanded', 'false');
  });

  it.each([
    [/12-month average/, 1500],
    [/3-month average/, 900],
    [/My own figure/, 2000],
  ])('plans on %s on screen and headlessly', async (choice, amount) => {
    api.getExpenses.mockResolvedValue([
      spend(6, 2100),
      spend(5, 2100),
      spend(4, 2100),
      spend(3, 900),
      spend(2, 900),
      spend(1, 900),
    ]);
    mount();
    await ready();
    fireEvent.click(row('Expenses'));
    // Starting from an average makes each pick, the own figure too, a change.
    fireEvent.click(screen.getByRole('radio', { name: /12-month average/ }));
    fireEvent.click(screen.getByRole('radio', { name: choice }));
    if (amount === 2000)
      fireEvent.change(screen.getByLabelText('Monthly expenses'), {
        target: { value: '2000' },
      });

    expect(row('Expenses')).toHaveTextContent(formatSGD(amount));
    await waitFor(() => expect(published).toHaveBeenLastCalledWith(amount));
  });

  it('leaves no plan digit anywhere while amounts are hidden', async () => {
    const { container } = mount(snapshot(10000, 8000));
    await ready();
    fireEvent.click(screen.getByRole('button', { name: 'Hide amounts' }));

    const expectNoDigits = () => {
      expect(container.textContent).not.toMatch(/\d/);
      for (const element of container.querySelectorAll('[aria-label]'))
        expect(element.getAttribute('aria-label')).not.toMatch(/\d/);
      for (const input of container.querySelectorAll('input'))
        expect(input).toHaveValue(input.type === 'radio' ? 'on' : null);
    };
    expectNoDigits();
    for (const name of ['Insurance', 'Tithe']) {
      fireEvent.click(row(name));
      expectNoDigits();
    }
  });
});

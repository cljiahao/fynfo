// @vitest-environment jsdom
import { SalaryPlanner } from '@/features/assets/components/salary-planner';
import {
  AmountVisibilityProvider,
  AmountVisibilityToggle,
} from '@/features/privacy';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@testing-library/jest-dom/vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { addMonths } from 'date-fns/addMonths';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { salaryRow } from '../../helpers/salary-fixture';

const api = vi.hoisted(() => ({
  getSalaryRecords: vi.fn(),
  getExpenses: vi.fn(),
  getPlannerSettings: vi.fn(),
  upsertPlannerSettings: vi.fn(),
  getScenarios: vi.fn(),
  getHouseholdPlanInput: vi.fn(),
}));
vi.mock('@/features/salary/actions/salary-actions', () => ({
  getSalaryRecords: api.getSalaryRecords,
}));
vi.mock('@/features/expenses/actions/expense-actions', () => ({
  getExpenses: api.getExpenses,
}));
vi.mock('@/features/assets/actions/planner-actions', () => ({
  getPlannerSettings: api.getPlannerSettings,
  upsertPlannerSettings: api.upsertPlannerSettings,
}));
vi.mock('@/features/assets/actions/scenario-actions', () => ({
  getScenarios: api.getScenarios,
  createScenario: vi.fn(),
  updateScenario: vi.fn(),
  deleteScenario: vi.fn(),
}));
vi.mock('@/features/household/actions/plan-actions', () => ({
  getHouseholdPlanInput: api.getHouseholdPlanInput,
}));

const scenarioInputs = vi.hoisted(() => ({ last: null as unknown }));
const plannerValues = vi.hoisted(() => ({
  last: null as null | { householdEarmark: number },
}));
vi.mock('@/features/assets/components/planning-scenarios', () => ({
  PlanningScenarios: ({ inputs }: { inputs: unknown }) => {
    scenarioInputs.last = inputs;
    return null;
  },
}));

const OVERRIDE_KEY = 'fynfo:planner-expenses-override';

function monthsAgoIso(months: number): string {
  const now = new Date();
  return new Date(
    now.getFullYear(),
    now.getMonth() - months,
    15,
    12
  ).toISOString();
}

function expense(id: string, monthsAgo: number, amount: number) {
  return {
    id,
    date: monthsAgoIso(monthsAgo),
    type: 'food_drink',
    item: id,
    info: '',
    amount,
    splitType: 'self',
    splits: [],
  };
}

function planInput(
  state: 'none' | 'locked' | 'ready',
  targetAmount = 0,
  monthsAhead = 6
) {
  // addMonths clamps to the month's last day, where setMonth overflows into the next.
  // Noon keeps the UTC date the planner reads on the same day.
  const due = addMonths(new Date(), monthsAhead);
  due.setHours(12, 0, 0, 0);
  const goals =
    state === 'ready' && targetAmount > 0
      ? [
          {
            id: 'g1',
            name: 'Holiday',
            targetDate: due.toISOString(),
            createdAt: new Date().toISOString(),
            targetAmount,
            contributed: 0,
            remaining: targetAmount,
            share: 1,
            items: [],
          },
        ]
      : [];
  return {
    state,
    isDefaultSplit: false,
    callerShares: { default: 0.5 },
    goals,
    budgets: [],
  };
}

function mount(
  snapshot?: React.ComponentProps<typeof SalaryPlanner>['snapshot']
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <AmountVisibilityProvider>
        <AmountVisibilityToggle />
        <SalaryPlanner
          snapshot={snapshot}
          onPlannerValuesChange={(v) => {
            plannerValues.last = v;
          }}
        />
      </AmountVisibilityProvider>
    </QueryClientProvider>
  );
}

beforeEach(() => {
  plannerValues.last = null;
  window.localStorage.clear();
  api.getSalaryRecords.mockResolvedValue([salaryRow('2026-01', 5000, 0)]);
  api.getExpenses.mockResolvedValue([
    expense('a', 1, 1000),
    expense('b', 2, 1000),
  ]);
  api.getPlannerSettings.mockResolvedValue(null);
  api.upsertPlannerSettings.mockResolvedValue(undefined);
  api.getScenarios.mockResolvedValue([]);
  api.getHouseholdPlanInput.mockResolvedValue(planInput('none'));
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const openExpenses = async () =>
  fireEvent.click(await screen.findByRole('button', { name: /^Expenses/ }));
const radio = (name: RegExp) => screen.getByRole('radio', { name });

describe('planner expenses source', () => {
  it('follows the recent average, then keeps an own figure until switched back', async () => {
    mount();
    await openExpenses();
    expect(radio(/12-month average \$1,000/)).toBeChecked();

    fireEvent.click(radio(/My own figure/));
    fireEvent.change(screen.getByLabelText('Monthly expenses'), {
      target: { value: '1500' },
    });
    expect(screen.getByRole('button', { name: /^Expenses/ })).toHaveTextContent(
      'Your own figure'
    );
    expect(window.localStorage.getItem(OVERRIDE_KEY)).toBe('1500');

    fireEvent.click(radio(/12-month average/));
    expect(screen.getByRole('button', { name: /^Expenses/ })).toHaveTextContent(
      '12-month average'
    );
    expect(window.localStorage.getItem(OVERRIDE_KEY)).toBeNull();
  });

  it('restores a stored own figure on mount', async () => {
    window.localStorage.setItem(OVERRIDE_KEY, '777');
    mount();
    await openExpenses();
    expect(radio(/My own figure/)).toBeChecked();
    expect(screen.getByLabelText('Monthly expenses')).toHaveValue(777);
  });
});

async function openHousehold() {
  fireEvent.click(await screen.findByRole('button', { name: /^Household/ }));
}

describe('planner household states', () => {
  it('has no Household line when there is no household', async () => {
    mount();
    await screen.findByText('You can invest each month');
    expect(screen.queryByRole('button', { name: /^Household/ })).toBeNull();
    expect(screen.queryByText(/Unlock your household/)).toBeNull();
  });

  it('prompts to unlock when the household key is not in session', async () => {
    api.getHouseholdPlanInput.mockResolvedValue(planInput('locked'));
    mount();
    expect(await screen.findByText(/Unlock your household/)).toBeTruthy();
  });

  it('says household is not included while loading', async () => {
    api.getHouseholdPlanInput.mockReturnValue(new Promise(() => undefined));
    mount();
    expect(
      await screen.findByText(/Loading household commitments/)
    ).toBeTruthy();
  });

  it('says household is not included when the plan fails to load', async () => {
    api.getHouseholdPlanInput.mockRejectedValue(new Error('boom'));
    mount();
    expect(
      await screen.findByText(/could not be loaded, so they are not included/)
    ).toBeTruthy();
    expect(screen.getByTestId('planner-salary')).toBeTruthy();
  });

  it('shows the set-aside line, table and recommendations when ready', async () => {
    api.getHouseholdPlanInput.mockResolvedValue(planInput('ready', 6000));
    mount();
    await openHousehold();
    expect(await screen.findByText(/Set aside .* this month/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Holiday' })).toBeTruthy();
    expect(screen.getByText(/counted twice/)).toBeTruthy();
    expect(screen.queryByText(/horizon/i)).toBeNull();
  });

  it('masks the Household amounts when amounts are hidden', async () => {
    api.getHouseholdPlanInput.mockResolvedValue(planInput('ready', 6000));
    mount();
    await openHousehold();
    const line = await screen.findByText(/Set aside .* this month/);
    expect(line.textContent).toMatch(/1,000/);
    const panel = line.parentElement as HTMLElement;
    expect(panel.textContent).toMatch(/6,000/);

    fireEvent.click(screen.getByRole('button', { name: 'Hide amounts' }));
    expect(panel.textContent).not.toMatch(/\$/);
    expect(panel.textContent).not.toMatch(/1,000|6,000/);
  });

  it('shows the shortfall alert when household exceeds take-home', async () => {
    api.getHouseholdPlanInput.mockResolvedValue(planInput('ready', 600000));
    mount();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/a month/);
    expect(alert).toHaveTextContent(/Savings and investment are 0/);
  });

  it('saves the household deduction in a scenario but never a reserve', async () => {
    api.getHouseholdPlanInput.mockResolvedValue(planInput('ready', 6000));
    mount();
    await screen.findByText('You can invest each month');
    await waitFor(() =>
      expect(scenarioInputs.last).toHaveProperty('householdMonthlyDeduction')
    );
    expect(scenarioInputs.last).not.toHaveProperty('householdReserve');
  });

  it('leaves the scenario payload without household fields when there is no household', async () => {
    mount();
    await screen.findByText('You can invest each month');
    expect(scenarioInputs.last).not.toHaveProperty('householdMonthlyDeduction');
    expect(scenarioInputs.last).not.toHaveProperty('householdReserve');
  });

  it('collapsed Household row reads as the set-aside line with a masked amount', async () => {
    api.getHouseholdPlanInput.mockResolvedValue(planInput('ready', 6000));
    mount();
    const row = await screen.findByRole('button', { name: /^Household/ });
    expect(row).toHaveTextContent('Your share of goals and budgets');
    expect(row.textContent).toMatch(/1,000/);
    fireEvent.click(screen.getByRole('button', { name: 'Hide amounts' }));
    expect(row.textContent).not.toMatch(/1,000/);
  });

  it('lifts the earmark as the surplus used when the household is ready', async () => {
    api.getHouseholdPlanInput.mockResolvedValue(planInput('ready', 6000));
    mount({
      id: '2026-01',
      entries: [{ category: 'savings', account: 'Bank', amount: 1000000 }],
    });
    await waitFor(() =>
      expect(plannerValues.last?.householdEarmark).toBe(6000)
    );
  });

  it.each([
    [
      'none',
      () => api.getHouseholdPlanInput.mockResolvedValue(planInput('none')),
    ],
    [
      'locked',
      () => api.getHouseholdPlanInput.mockResolvedValue(planInput('locked')),
    ],
    [
      'loading',
      () =>
        api.getHouseholdPlanInput.mockReturnValue(new Promise(() => undefined)),
    ],
    [
      'error',
      () => api.getHouseholdPlanInput.mockRejectedValue(new Error('boom')),
    ],
  ])(
    'lifts a zero earmark when the household is %s',
    async (_name, arrange) => {
      arrange();
      mount({
        id: '2026-01',
        entries: [{ category: 'savings', account: 'Bank', amount: 1000000 }],
      });
      await screen.findByText('You can invest each month');
      await waitFor(() => expect(plannerValues.last).not.toBeNull());
      expect(plannerValues.last?.householdEarmark).toBe(0);
    }
  );

  it('does not offer a household horizon beside the targets', async () => {
    api.getHouseholdPlanInput.mockResolvedValue(planInput('ready', 6000));
    mount();
    await screen.findByText('You can invest each month');
    await screen.findByLabelText('Emergency fund months');
    expect(screen.queryByLabelText(/horizon/i)).toBeNull();
  });
});

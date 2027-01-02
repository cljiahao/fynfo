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
  getHouseholdPlanInput: vi.fn(),
  unlockHousehold: vi.fn(),
  toastError: vi.fn(),
}));
vi.mock('sonner', () => ({ toast: { error: api.toastError } }));
vi.mock('@/features/household/actions/household-actions', () => ({
  unlockHousehold: api.unlockHousehold,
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
vi.mock('@/features/household/actions/plan-actions', () => ({
  getHouseholdPlanInput: api.getHouseholdPlanInput,
}));

const plannerValues = vi.hoisted(() => ({
  last: null as null | { householdEarmark: number },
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

function deferred() {
  let resolve: (value: unknown) => void = () => {};
  let reject: (reason: Error) => void = () => {};
  const promise = new Promise((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}
type Deferred = ReturnType<typeof deferred>;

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
  return client;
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

const heading = () =>
  screen.getByRole('heading', { name: /^You can invest each month/ })
    .textContent;
const PLAIN = 'You can invest each month';
const BEFORE = 'You can invest each month, before household goals';
const unlockButton = () =>
  screen.findByRole('button', { name: 'Unlock household' });

describe('planner household states', () => {
  it('has no Household line when there is no household', async () => {
    mount();
    await screen.findByText(PLAIN);
    await waitFor(() =>
      expect(screen.queryByText(/Loading household/)).toBeNull()
    );
    expect(screen.queryByText('Household')).toBeNull();
    expect(
      screen.queryByRole('button', { name: /Unlock|^Retry|^Household/ })
    ).toBeNull();
    expect(heading()).toBe(PLAIN);
  });

  it('keeps the row with Unlock while the household is locked', async () => {
    api.getHouseholdPlanInput.mockResolvedValue(planInput('locked'));
    mount();
    const row = (await unlockButton()).closest('li');
    expect(row).toHaveTextContent(
      'Household Shared goals and budgets are not included Locked'
    );
    expect(screen.queryByRole('button', { name: /^Household/ })).toBeNull();
    expect(screen.queryByText(/Unlock your household/)).toBeNull();
    expect(heading()).toBe(BEFORE);

    fireEvent.click(screen.getByRole('button', { name: 'Hide amounts' }));
    expect(await unlockButton()).toHaveAttribute('aria-disabled', 'false');
  });

  it('says household is not included while loading, with no row', async () => {
    api.getHouseholdPlanInput.mockReturnValue(new Promise(() => undefined));
    mount();
    expect(
      await screen.findByText(/Loading household commitments/)
    ).toBeVisible();
    expect(screen.queryByText('Household')).toBeNull();
    expect(heading()).toBe(PLAIN);
  });

  it('keeps the row with Retry when the plan was not loaded', async () => {
    api.getHouseholdPlanInput.mockRejectedValue(new Error('boom'));
    mount();
    const retry = await screen.findByRole('button', { name: 'Retry' });
    expect(retry.closest('li')).toHaveTextContent(
      'Household Shared goals and budgets are not included Not loaded'
    );
    expect(screen.queryByText(/could not be loaded/)).toBeNull();
    expect(heading()).toBe(BEFORE);
  });

  async function retryHeld() {
    api.getHouseholdPlanInput.mockRejectedValueOnce(new Error('boom'));
    const held = deferred();
    api.getHouseholdPlanInput.mockReturnValueOnce(held.promise);
    const client = mount();
    const retry = await screen.findByRole('button', { name: 'Retry' });
    retry.focus();
    fireEvent.click(retry);
    await waitFor(() => expect(retry).toHaveTextContent('Retrying'));
    expect(retry).toHaveAttribute('aria-disabled', 'true');
    expect(retry).toHaveFocus();
    expect(retry.closest('li')).toHaveTextContent('Not loaded');
    expect(screen.queryByText(/Loading household/)).toBeNull();
    expect(heading()).toBe(BEFORE);
    return { held, retry, client };
  }

  it('moves focus to the Household row when Retry loads it', async () => {
    const { held } = await retryHeld();
    held.resolve(planInput('ready', 6000));
    const row = await screen.findByRole('button', { name: /^Household/ });
    await waitFor(() => expect(row).toHaveFocus());
  });

  it('leaves focus on Retry when it fails again', async () => {
    const { held, retry, client } = await retryHeld();
    held.reject(new Error('boom'));
    await waitFor(() => expect(retry).toHaveTextContent('Retry'));
    await waitFor(() =>
      expect(retry).toHaveAttribute('aria-disabled', 'false')
    );
    expect(retry).toHaveFocus();

    retry.blur();
    api.getHouseholdPlanInput.mockResolvedValue(planInput('ready', 6000));
    await client.refetchQueries();
    expect(
      await screen.findByRole('button', { name: /^Household/ })
    ).not.toHaveFocus();
  });

  it('drops the row when Retry finds no household', async () => {
    const { held } = await retryHeld();
    held.resolve(planInput('none'));
    await waitFor(() => expect(screen.queryByText('Household')).toBeNull());
    expect(heading()).toBe(PLAIN);
  });

  it('unlocks in place and moves focus to the Household row', async () => {
    let finish = () => {};
    api.getHouseholdPlanInput.mockResolvedValueOnce(planInput('locked'));
    api.getHouseholdPlanInput.mockResolvedValue(planInput('ready', 6000));
    api.unlockHousehold.mockReturnValue(
      new Promise<void>((resolve) => {
        finish = resolve;
      })
    );
    mount();
    fireEvent.click(await unlockButton());
    expect(
      await screen.findByRole('button', { name: 'Unlocking' })
    ).toHaveAttribute('aria-disabled', 'true');

    finish();
    const row = await screen.findByRole('button', { name: /^Household/ });
    await waitFor(() => expect(row).toHaveFocus());
    expect(row).toHaveTextContent('Details');
    expect(heading()).toBe(PLAIN);
    expect(api.toastError).not.toHaveBeenCalled();
  });

  it('says to unlock the vault first when Unlock fails', async () => {
    api.getHouseholdPlanInput.mockResolvedValue(planInput('locked'));
    api.unlockHousehold.mockRejectedValue(new Error('boom'));
    const client = mount();
    fireEvent.click(await unlockButton());
    await waitFor(() =>
      expect(api.toastError).toHaveBeenCalledWith(
        'Unlock your personal vault first, then try again.'
      )
    );
    expect(await unlockButton()).toHaveAttribute('aria-disabled', 'false');

    // An unlock that did not happen here must not take focus later.
    api.getHouseholdPlanInput.mockResolvedValue(planInput('ready', 6000));
    await client.refetchQueries();
    expect(
      await screen.findByRole('button', { name: /^Household/ })
    ).not.toHaveFocus();
  });

  async function unlockHeld() {
    api.getHouseholdPlanInput.mockResolvedValueOnce(planInput('locked'));
    const held = deferred();
    api.getHouseholdPlanInput.mockReturnValueOnce(held.promise);
    api.unlockHousehold.mockResolvedValue(undefined);
    const client = mount();
    const unlock = await unlockButton();
    unlock.focus();
    fireEvent.click(unlock);
    await waitFor(() =>
      expect(api.getHouseholdPlanInput).toHaveBeenCalledTimes(2)
    );
    // The unlock has answered, but the plan it changes has not been read yet.
    expect(unlock).toHaveTextContent('Unlocking');
    expect(unlock).toHaveAttribute('aria-disabled', 'true');
    return { held, unlock, client };
  }

  it('does not take focus back after it was moved elsewhere', async () => {
    const { held } = await unlockHeld();
    const elsewhere = screen.getByLabelText('Emergency fund months');
    elsewhere.focus();
    held.resolve(planInput('ready', 6000));
    await screen.findByRole('button', { name: /^Household/ });
    expect(elsewhere).toHaveFocus();
  });

  it.each([
    [
      'the plan cannot be read',
      (held: Deferred) => held.reject(new Error('boom')),
    ],
    [
      'the plan still says locked',
      (held: Deferred) => held.resolve(planInput('locked')),
    ],
  ])('frees Unlock and drops the focus move when %s', async (_name, end) => {
    const { held, unlock, client } = await unlockHeld();
    end(held);
    await waitFor(() =>
      expect(unlock).toHaveAttribute('aria-disabled', 'false')
    );
    expect(unlock).toHaveTextContent('Unlock');
    expect(api.toastError).toHaveBeenCalledExactlyOnceWith(
      'Household unlocked, but the plan could not be loaded. Try again.'
    );

    unlock.blur();
    api.getHouseholdPlanInput.mockResolvedValue(planInput('ready', 6000));
    await client.refetchQueries();
    expect(
      await screen.findByRole('button', { name: /^Household/ })
    ).not.toHaveFocus();
  });

  it('shows no error when Unlock finds no household', async () => {
    const { held } = await unlockHeld();
    held.resolve(planInput('none'));
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: /Unlock/ })
      ).not.toBeInTheDocument()
    );
    expect(api.toastError).not.toHaveBeenCalled();
  });

  it('leaves focus alone on an ordinary load', async () => {
    api.getHouseholdPlanInput.mockResolvedValue(planInput('ready', 6000));
    mount();
    expect(
      await screen.findByRole('button', { name: /^Household/ })
    ).not.toHaveFocus();
  });

  it('keeps the deducted household when a refetch fails', async () => {
    api.getHouseholdPlanInput.mockResolvedValueOnce(planInput('ready', 6000));
    api.getHouseholdPlanInput.mockRejectedValue(new Error('boom'));
    const client = mount();
    const row = await screen.findByRole('button', { name: /^Household/ });
    await client.refetchQueries();
    await waitFor(() =>
      expect(api.getHouseholdPlanInput).toHaveBeenCalledTimes(2)
    );
    expect(row.textContent).toMatch(/1,000/);
    expect(screen.queryByText('Not loaded')).toBeNull();
    expect(screen.queryByText(/could not be loaded/)).toBeNull();
    expect(heading()).toBe(PLAIN);
  });

  it('has no what-if on Monthly plan', async () => {
    mount();
    await screen.findByLabelText('Emergency fund months');
    expect(screen.queryByRole('button', { name: /what-if/i })).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'About saved scenarios' })
    ).toBeNull();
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
      await screen.findByText(/^You can invest each month/);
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

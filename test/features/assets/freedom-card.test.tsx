// @vitest-environment jsdom
import { FreedomCard } from '@/features/assets/components/freedom-card';
import {
  SalaryPlanner,
  type PlannerValues,
} from '@/features/assets/components/salary-planner';
import { EXPENSES_OVERRIDE_STORAGE_KEY } from '@/features/assets/hooks/use-expenses-override';
import { usePlannerValues } from '@/features/assets/hooks/use-planner-values';
import {
  AmountVisibilityProvider,
  useAmountVisibility,
} from '@/features/privacy';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@testing-library/jest-dom/vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { format } from 'date-fns/format';
import { useCallback, useEffect, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { salaryRow } from '../../helpers/salary-fixture';

const api = vi.hoisted(() => ({
  getSalaryRecords: vi.fn(),
  getExpenses: vi.fn(),
  getPlannerSettings: vi.fn(),
  upsertPlannerSettings: vi.fn(),
  saveFreedomAssumptions: vi.fn(),
  saveDividendAllowance: vi.fn(),
  getScenarios: vi.fn(),
  createScenario: vi.fn(),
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
  saveFreedomAssumptions: api.saveFreedomAssumptions,
  saveDividendAllowance: api.saveDividendAllowance,
}));
vi.mock('@/features/assets/actions/scenario-actions', () => ({
  getScenarios: api.getScenarios,
  createScenario: api.createScenario,
  updateScenario: vi.fn(),
  deleteScenario: vi.fn(),
}));
vi.mock('@/features/household/actions/plan-actions', () => ({
  getHouseholdPlanInput: api.getHouseholdPlanInput,
}));
vi.mock('@/features/equity', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/equity')>()),
  useDividends: () => ({ data: [] }),
  useExchangeRate: () => ({ data: 1.3, isError: false }),
}));

const published = vi.hoisted(() => ({ last: null as PlannerValues | null }));

const SETTINGS = {
  emergencyMonths: 6,
  warChestMonths: 6,
  titheEnabled: false,
  tithePct: 10,
  allowanceEnabled: false,
  allowancePct: 5,
  expenseBufferPct: 0,
};
const WITH_ASSUMPTIONS = {
  ...SETTINGS,
  freedomRealReturnPct: 4,
  freedomWithdrawalRatePct: 3.5,
};

const snapshot = (stocks: number) => ({
  id: '2026-10',
  entries: [{ category: 'stocks' as const, account: 'a', amount: stocks }],
});

const SNAPSHOT = snapshot(100_000);

function plannerValues(over: Partial<PlannerValues> = {}): PlannerValues {
  return {
    investmentAmount: 1000,
    emergencyFundGoal: 0,
    warChestGoal: 0,
    householdEarmark: 0,
    expenses: 3000,
    savingsAmt: 0,
    netAfterCpf: 8000,
    bufferAmt: 0,
    budgetsMonthly: 0,
    goalsMonthly: 0,
    householdGoalsMonthlyByYear: [],
    householdGoalEnds: [],
    householdIncluded: false,
    expenseDriftPct: null,
    expenseBasis: 'avg12',
    safetyRelease: null,
    ...over,
  };
}

function Hider() {
  const { hideAmounts } = useAmountVisibility();
  return <button onClick={hideAmounts}>Hide amounts</button>;
}

function wrap(children: React.ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return (
    <QueryClientProvider client={client}>
      <AmountVisibilityProvider>
        <Hider />
        {children}
      </AmountVisibilityProvider>
    </QueryClientProvider>
  );
}

function renderCard(
  planner: PlannerValues,
  stocks: number | null,
  settings: unknown = WITH_ASSUMPTIONS
) {
  api.getPlannerSettings.mockResolvedValue(settings);
  return render(
    wrap(
      <FreedomCard
        planner={planner}
        snapshot={stocks === null ? undefined : snapshot(stocks)}
      />
    )
  );
}

beforeEach(() => {
  window.localStorage.clear();
  api.upsertPlannerSettings.mockResolvedValue(undefined);
  api.getScenarios.mockResolvedValue([]);
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe('FreedomCard states', () => {
  it('invites assumptions when none are saved', async () => {
    renderCard(plannerValues(), 100_000, SETTINGS);
    expect(
      await screen.findByText(/Add your return and withdrawal assumptions/)
    ).toBeInTheDocument();
    expect(
      await screen.findByRole('button', { name: 'Save assumptions' })
    ).toBeInTheDocument();
  });

  it('opens with the assumptions, what each changes, and the dividend allowance', async () => {
    renderCard(plannerValues(), 100_000);
    expect(await screen.findByDisplayValue('3.5')).toHaveAccessibleDescription(
      'A higher rate means a smaller portfolio is enough.'
    );
    expect(
      screen.getByRole('heading', { name: 'Your assumptions' })
    ).toBeInTheDocument();
    expect(
      screen.getByText('A higher return brings your date closer.')
    ).toBeInTheDocument();
    expect(
      screen.getByText('Shows whether your pace gets you there by then.')
    ).toBeInTheDocument();
    expect(screen.queryByText(/edited in your plan settings/)).toBeNull();
    // No dividends are logged here, and the fields are still offered.
    expect(
      screen.getByText('Dividend allowance', { selector: 'summary' })
    ).toBeInTheDocument();
    expect(
      screen.getByLabelText('Dividend allowance starts at coverage')
    ).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /settings/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /detail/ })).toBeNull();
  });

  it('blanks the assumptions while hidden and brings the draft back', async () => {
    function Show() {
      const { showAmounts } = useAmountVisibility();
      return <button onClick={showAmounts}>Show amounts</button>;
    }
    api.getPlannerSettings.mockResolvedValue({
      ...WITH_ASSUMPTIONS,
      freedomTargetYear: 2060,
    });
    render(
      wrap(
        <>
          <Show />
          <FreedomCard
            planner={plannerValues({ savingsAmt: 800 })}
            snapshot={SNAPSHOT}
          />
        </>
      )
    );
    const rate = await screen.findByLabelText(/^Withdrawal rate/);
    const year = screen.getByLabelText(/^Target year/);
    fireEvent.change(rate, { target: { value: '4.2' } });
    expect(screen.getByText(/target year of 2060/)).toBeInTheDocument();
    expect(screen.getByText(/Savings rate \d+%/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Hide amounts' }));
    expect(screen.getByLabelText(/^Real return/)).toHaveValue(null);
    expect(rate).toHaveValue(null);
    expect(year).toHaveValue(null);
    expect(screen.queryByText(/target year of 2060/)).toBeNull();
    expect(screen.queryByText(/Savings rate \d+%/)).toBeNull();
    fireEvent.submit(rate.closest('form') as HTMLFormElement);
    expect(api.saveFreedomAssumptions).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Show amounts' }));
    expect(screen.getByLabelText(/^Real return/)).toHaveValue(4);
    expect(rate).toHaveValue(4.2);
    expect(year).toHaveValue(2060);
    expect(screen.getByText(/target year of 2060/)).toBeInTheDocument();
  });

  it('holds the form back until the saved values have arrived', () => {
    api.getPlannerSettings.mockReturnValue(new Promise(() => {}));
    render(wrap(<FreedomCard planner={plannerValues()} snapshot={SNAPSHOT} />));
    expect(
      screen.queryByRole('button', { name: 'Save assumptions' })
    ).toBeNull();
  });

  it('asks for expenses when there is no living cost', async () => {
    renderCard(plannerValues({ expenses: 0 }), 100_000);
    expect(
      await screen.findByText('Add expenses to set a freedom number.')
    ).toBeInTheDocument();
  });

  it('says the projection is unavailable for unusable figures', async () => {
    renderCard(plannerValues({ expenses: Number.NaN }), 100_000);
    expect(
      await screen.findByText(/Projection unavailable/)
    ).toBeInTheDocument();
  });

  it('leads with the empty portfolio when nothing is invested', async () => {
    renderCard(plannerValues(), null);
    expect(
      await screen.findByText(/No invested portfolio yet\. On track for/)
    ).toBeInTheDocument();
  });

  it('says so when the portfolio already covers living costs', async () => {
    renderCard(plannerValues(), 10_000_000);
    expect(
      await screen.findByText(
        'Your portfolio already covers your living costs at your assumptions.'
      )
    ).toBeInTheDocument();
    const row = screen.getByText('Base case').closest('div') as HTMLElement;
    expect(row).toHaveTextContent(format(new Date(), 'MMM yyyy'));
  });

  it('says when the date is not reached within the cap', async () => {
    renderCard(plannerValues({ expenses: 100_000, investmentAmount: 0 }), 1000);
    expect(
      await screen.findByText(/Not reached within 60 years at this pace\./)
    ).toBeInTheDocument();
  });

  it('says when only the low case is not reached', async () => {
    renderCard(
      plannerValues({ expenses: 1450, investmentAmount: 0 }),
      100_000,
      {
        ...SETTINGS,
        freedomRealReturnPct: 2,
        freedomWithdrawalRatePct: 3.5,
      }
    );
    expect(
      await screen.findByText(/From \d{4}; the low case is not reached/)
    ).toBeInTheDocument();
  });

  it('shows a range with its assumptions and the disclaimer', async () => {
    renderCard(plannerValues(), 100_000);
    expect(
      await screen.findByText(/\d+% of the way\. On track for/)
    ).toBeInTheDocument();
    expect(
      screen.getByText('Assumes 4% real return (+/- 2), 3.5% withdrawal rate.')
    ).toBeInTheDocument();
    expect(screen.getByText(/not a forecast or advice/)).toBeInTheDocument();
  });

  it('frames the yearly table with its heading and right-aligns whole dollars', async () => {
    renderCard(plannerValues(), 100_000);
    const table = await screen.findByRole('table');
    const frame = table.closest('[data-slot="table-frame"]') as HTMLElement;
    expect(
      within(frame).getByRole('heading', { name: 'Year by year (base case)' })
    ).toBeInTheDocument();
    const [year, ...figures] = within(table).getAllByRole('cell').slice(0, 3);
    expect(year).toHaveClass('whitespace-nowrap');
    expect(year.className).not.toContain('text-right');
    for (const cell of figures) {
      expect(cell).toHaveClass('text-right', 'tabular-nums');
      expect(cell.textContent).toMatch(/^-?\$[\d,]+$/);
    }
  });
});

describe('FreedomCard levers', () => {
  const endMonth = format(
    new Date(new Date().getFullYear(), new Date().getMonth() + 6, 1),
    'yyyy-MM'
  );
  const withLevers = (over: Partial<PlannerValues> = {}) =>
    plannerValues({
      expenseDriftPct: 20,
      householdIncluded: true,
      householdGoalEnds: [
        { goalId: 'g1', name: 'Holiday', endMonth, extraInvesting: 300 },
      ],
      ...over,
    });

  async function openLevers() {
    const heading = await screen.findByRole('heading', {
      name: 'What could move it',
    });
    const showAll = screen.queryByRole('button', { name: 'Show all' });
    if (showAll) fireEvent.click(showAll);
    return heading.parentElement as HTMLElement;
  }

  it('masks goal names and amounts but not percentages or years when hidden', async () => {
    renderCard(withLevers(), 100_000);
    const levers = await openLevers();
    expect(levers).toHaveTextContent(/Holiday/);
    expect(levers).toHaveTextContent(/\$300/);

    fireEvent.click(screen.getByRole('button', { name: 'Hide amounts' }));
    expect(levers).not.toHaveTextContent(/Holiday/);
    expect(levers).not.toHaveTextContent(/\$/);
    expect(levers).not.toHaveTextContent(/300/);
    expect(levers).toHaveTextContent(/20% above/);
    expect(levers).toHaveTextContent(new RegExp(endMonth.slice(0, 4)));
    expect(screen.getByText(/\d+% of the way/)).toBeInTheDocument();
  });

  it('words the drift against the 12-month average without an override', async () => {
    renderCard(withLevers(), 100_000);
    const levers = await openLevers();
    expect(levers).toHaveTextContent(/above your 12-month average/);
  });

  it('words the drift against planner expenses when an override is active', async () => {
    renderCard(withLevers({ expenseBasis: 'own' }), 100_000);
    const levers = await openLevers();
    expect(levers).toHaveTextContent(
      /12-month spending is 20% above the expenses entered in the planner/
    );
    expect(levers).not.toHaveTextContent(/above your 12-month average/);
  });
});

describe('FreedomCard layout at 375px', () => {
  it('uses no fixed widths outside the scrolling table', async () => {
    const { container } = renderCard(
      plannerValues({ householdIncluded: true, expenseDriftPct: 20 }),
      100_000
    );
    const table = await screen.findByRole('table');
    expect(table.closest('.overflow-x-auto')).not.toBeNull();

    const fixed =
      /(^|\s)(w-\[[^\]]+\]|min-w-(?!0(\s|$))\S+|w-screen|w-\d{2,}|max-w-none)(\s|$)/;
    const offenders = Array.from(container.querySelectorAll('*'))
      .filter((el) => !el.closest('.overflow-x-auto'))
      .filter((el) => fixed.test(el.getAttribute('class') ?? ''))
      .map((el) => el.getAttribute('class'));
    expect(offenders).toEqual([]);
  });
});

describe('household unavailable', () => {
  function Harness() {
    const [values, setValues] = useState<PlannerValues | null>(null);
    const onChange = useCallback((next: PlannerValues) => {
      published.last = next;
      setValues(next);
    }, []);
    return (
      <>
        <SalaryPlanner snapshot={SNAPSHOT} onPlannerValuesChange={onChange} />
        {values && <FreedomCard planner={values} snapshot={SNAPSHOT} />}
      </>
    );
  }

  async function runCase(arrange: () => void) {
    published.last = null;
    api.getSalaryRecords.mockResolvedValue([salaryRow('2026-01', 5000, 0)]);
    const date = (months: number) =>
      new Date(
        new Date().getFullYear(),
        new Date().getMonth() - months,
        15,
        12
      ).toISOString();
    api.getExpenses.mockResolvedValue(
      [1, 2].map((months) => ({
        id: `e${months}`,
        date: date(months),
        type: 'food_drink',
        item: 'x',
        info: '',
        amount: 1000,
        splitType: 'self',
        splits: [],
      }))
    );
    api.getPlannerSettings.mockResolvedValue(WITH_ASSUMPTIONS);
    arrange();
    render(wrap(<Harness />));
    await screen.findByText('You can invest each month');
    await waitFor(() => expect(published.last?.expenses).toBe(1000));
    const summary = (await screen.findByText(/\d+% of the way\. On track for/))
      .textContent;
    expect(
      await screen.findByText('Household goals not included.')
    ).toBeInTheDocument();
    const values = published.last;
    if (values === null) throw new Error('planner values were not published');
    cleanup();
    return { summary, values };
  }

  it('matches the no-household projection for locked, loading and error', async () => {
    const baseline = await runCase(() =>
      api.getHouseholdPlanInput.mockResolvedValue({
        state: 'none',
        isDefaultSplit: false,
        callerShares: { default: 0.5 },
        goals: [],
        budgets: [],
      })
    );
    const cases: [string, () => void][] = [
      [
        'locked',
        () =>
          api.getHouseholdPlanInput.mockResolvedValue({
            state: 'locked',
            isDefaultSplit: false,
            callerShares: { default: 0.5 },
            goals: [],
            budgets: [],
          }),
      ],
      [
        'loading',
        () =>
          api.getHouseholdPlanInput.mockReturnValue(
            new Promise(() => undefined)
          ),
      ],
      [
        'error',
        () => api.getHouseholdPlanInput.mockRejectedValue(new Error('boom')),
      ],
    ];
    for (const [, arrange] of cases) {
      const result = await runCase(arrange);
      expect(result.summary).toBe(baseline.summary);
      expect(result.values).toEqual(baseline.values);
    }
    expect(baseline.values).toMatchObject({
      householdIncluded: false,
      householdGoalsMonthlyByYear: [],
      householdGoalEnds: [],
      budgetsMonthly: 0,
      goalsMonthly: 0,
      householdEarmark: 0,
    });
  });
});

describe('FreedomCard what-if', () => {
  const budgets = [{ id: 'b1', monthlyAmount: 1000, share: 0.5 }];
  const goals = [
    {
      id: 'g1',
      name: 'Holiday',
      targetDate: new Date(new Date().getFullYear() + 2, 0, 15).toISOString(),
      createdAt: '2026-10-01T00:00:00.000Z',
      targetAmount: 12000,
      contributed: 0,
      remaining: 12000,
      share: 1,
      items: [],
    },
  ];
  const household = (state: 'ready' | 'locked') => ({
    state,
    isDefaultSplit: false,
    callerShares: { default: 0.5 },
    goals: state === 'ready' ? goals : [],
    budgets: state === 'ready' ? budgets : [],
  });

  function Live({ stocks }: { stocks: number | null }) {
    const current = stocks === null ? undefined : snapshot(stocks);
    const planner = usePlannerValues(current, true);
    useEffect(() => {
      published.last = planner;
    }, [planner]);
    if (planner === null) return null;
    return <FreedomCard planner={planner} snapshot={current} />;
  }

  async function openWhatIf(
    state: 'ready' | 'locked',
    stocks: number | null = 100_000
  ) {
    published.last = null;
    api.getSalaryRecords.mockResolvedValue([salaryRow('2026-01', 8000, 0)]);
    api.getExpenses.mockResolvedValue([]);
    window.localStorage.setItem(EXPENSES_OVERRIDE_STORAGE_KEY, '3000');
    api.getPlannerSettings.mockResolvedValue({
      ...WITH_ASSUMPTIONS,
      expenseBufferPct: 10,
    });
    api.getHouseholdPlanInput.mockResolvedValue(household(state));
    render(wrap(<Live stocks={stocks} />));
    fireEvent.click(
      await screen.findByRole('button', { name: /Try a what-if/ })
    );
    fireEvent.click(await screen.findByRole('button', { name: 'New what-if' }));
    return screen.getByRole('dialog');
  }

  it('reads the same as the live date with household goals, budgets and a safety release', async () => {
    const dialog = await openWhatIf('ready');
    expect(published.last?.goalsMonthly).toBeGreaterThan(0);
    expect(published.last?.budgetsMonthly).toBe(500);
    expect(published.last?.safetyRelease).not.toBeNull();
    expect(
      within(dialog).getByTestId('scenario-freedom-date')
    ).toHaveTextContent('same as your live date');

    fireEvent.change(within(dialog).getByLabelText(/Est\. Expenses/), {
      target: { value: '4000' },
    });
    expect(
      within(dialog).getByTestId('scenario-freedom-date')
    ).toHaveTextContent(/later than your live date/);
  });

  it('reads the same as the live date while the household is locked', async () => {
    const dialog = await openWhatIf('locked');
    expect(
      within(dialog).getByTestId('scenario-freedom-date')
    ).toHaveTextContent('same as your live date');
    expect(
      within(dialog).getByText(
        'Household goals not included, as in your live date.'
      )
    ).toBeInTheDocument();
  });

  it('shows the date with no snapshot', async () => {
    const dialog = await openWhatIf('ready', null);
    expect(
      within(dialog).getByTestId('scenario-freedom-date')
    ).toHaveTextContent('same as your live date');
  });

  it('is there without assumptions, and hidden amounts keep it disabled', async () => {
    api.getSalaryRecords.mockResolvedValue([salaryRow('2026-01', 8000, 0)]);
    renderCard(plannerValues(), 100_000, SETTINGS);
    fireEvent.click(
      await screen.findByRole('button', { name: /Try a what-if/ })
    );
    fireEvent.click(screen.getByRole('button', { name: 'Hide amounts' }));
    expect(screen.getByRole('button', { name: 'New what-if' })).toBeDisabled();
  });
});

describe('FreedomCard new what-if inputs', () => {
  async function savedInputs(planner: PlannerValues) {
    api.getSalaryRecords.mockResolvedValue([salaryRow('2026-01', 6000, 0)]);
    api.getPlannerSettings.mockResolvedValue({
      ...WITH_ASSUMPTIONS,
      insurancePct: 3,
    });
    api.createScenario.mockResolvedValue({
      status: 'CREATED',
      id: '11111111-1111-4111-8111-111111111111',
      revision: '1',
    });
    render(
      wrap(
        <FreedomCard
          planner={planner}
          snapshot={{
            id: '2026-10',
            entries: [
              { category: 'savings', account: 'Bank', amount: 12_000 },
              { category: 'bonds', account: 'Bond', amount: 7_000 },
            ],
          }}
        />
      )
    );
    fireEvent.click(
      await screen.findByRole('button', { name: /Try a what-if/ })
    );
    fireEvent.click(await screen.findByRole('button', { name: 'New what-if' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Scenario name'), {
      target: { value: 'New' },
    });
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Save as new' })
    );
    await waitFor(() => expect(api.createScenario).toHaveBeenCalledOnce());
    return api.createScenario.mock.calls[0][0].payload.inputs;
  }

  it('captures salary, balances, insurance and the household deduction', async () => {
    const inputs = await savedInputs(
      plannerValues({ goalsMonthly: 400, budgetsMonthly: 250 })
    );
    expect(inputs).toMatchObject({
      salary: 6000,
      expenses: 3000,
      insurancePctInput: 3,
      currentSavings: 12_000,
      currentBonds: 7_000,
      householdMonthlyDeduction: 650,
    });
    expect(inputs).not.toHaveProperty('householdReserve');
  });

  it('leaves out the deduction when there is none', async () => {
    const inputs = await savedInputs(plannerValues());
    expect(inputs).not.toHaveProperty('householdMonthlyDeduction');
    expect(inputs).not.toHaveProperty('householdReserve');
  });
});

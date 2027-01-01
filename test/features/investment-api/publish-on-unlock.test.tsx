// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Callbacks = {
  onSuccess?: (r: { published: number }) => void;
  onSettled?: () => void;
};

let publishedResult = 1;
const mutate = vi.fn((_input: unknown, options?: Callbacks) => {
  options?.onSuccess?.({ published: publishedResult });
  options?.onSettled?.();
});
let snapshots: { data: unknown };
let settings: { isSuccess: boolean; data: unknown };
let expenses: { data: unknown };
let trades: { isSuccess: boolean; isError: boolean; data: unknown };
type Budget = {
  target: number;
  quarterly: number;
  quarterSpent: number;
  quarterRemaining: number;
  deployableCash: number;
};
let budgets: { sg: Budget; us: Budget } | null;

function makeBudgets(deployableCash: number) {
  const one = {
    target: 0,
    quarterly: 900,
    quarterSpent: 0,
    quarterRemaining: 900,
    deployableCash,
  };
  return { sg: one, us: { ...one, quarterly: 600, quarterRemaining: 600 } };
}
const investableFor = (deployableCash: number) => ({
  sg: {
    quarterly: 900,
    quarter_remaining: 900,
    deployable_cash: deployableCash,
  },
  us: {
    quarterly: 600,
    quarter_remaining: 600,
    deployable_cash: deployableCash,
  },
});

// Only the averages are faked; the resolver that reads the stored choice is real.
let recentMonthsWithSpend = 3;
vi.mock('@/features/assets/lib/salary-plan', () => ({
  calcRecentAvgExpense: (_rows: unknown, _now: Date, months: number) =>
    months === 3
      ? { average: 800, monthsWithSpend: recentMonthsWithSpend }
      : { average: 1000, monthsWithSpend: 12 },
}));
vi.mock('@/features/assets', async () => ({
  ...(await import('@/features/assets/lib/planner-expenses')),
  derivePersonalSurplus: ({
    snapshots: s,
    override,
  }: {
    snapshots: unknown[];
    override: number | null;
  }) => (s.length > 0 ? 4321 - (override ?? 0) : null),
  // The real store, so a change to the figure is seen exactly as in the app.
  useExpensesChoiceAtMount: (
    await import('@/features/assets/hooks/use-expenses-override')
  ).useExpensesChoiceAtMount,
  useInvestableBudgets: () => budgets,
  usePlannerSettings: () => settings,
  useSnapshots: () => snapshots,
}));
// The portfolio view's reads.
type Timed = Query & { dataUpdatedAt: number };
let dividends: Query;
let prices: Query;
let fxQuery: Timed;
const useStockPrices = vi.fn((_tickers: string[], _markets: unknown) => prices);
vi.mock('@/features/equity', () => ({
  useTrades: () => trades,
  useDividends: () => dividends,
  useStockPrices: (tickers: string[], markets: unknown) =>
    useStockPrices(tickers, markets),
  useExchangeRate: () => fxQuery,
  holdingMarkets: (rows: { ticker: string; market: string }[]) =>
    Object.fromEntries(rows.map((r) => [r.ticker, r.market])),
  validExchangeRate: (rate: unknown) =>
    typeof rate === 'number' && Number.isFinite(rate) && rate > 0,
  computeHoldings: (rows: { ticker: string; shares: number }[]) =>
    rows.map((r) => ({
      ticker: r.ticker,
      market: 'US',
      shares: r.shares,
      avgBuyPrice: 99,
      costBasis: 99,
    })),
}));
vi.mock('@/features/expenses', () => ({ useExpenses: () => expenses }));
vi.mock('@/features/investment-api/hooks/use-publish-summary', () => ({
  usePublishSummary: () => ({ mutate }),
}));

// The planning view publisher.
type Query = { isSuccess: boolean; isError: boolean; data: unknown };
const settled = (data: unknown): Query => ({
  isSuccess: true,
  isError: false,
  data,
});
const loading: Query = { isSuccess: false, isError: false, data: undefined };
let household: Query;
let profile: Query;
let viewsResult = 1;
const mutateViews = vi.fn((_input: unknown, options?: Callbacks) => {
  options?.onSuccess?.({ published: viewsResult });
  options?.onSettled?.();
});
const buildPlanningView = vi.fn((input: { birthYear?: number | null }) =>
  input.birthYear === undefined
    ? null
    : { v: 1, as_of: '2026-12-12', birth_year: input.birthYear }
);
vi.mock('@/features/household', () => ({ useHouseholdPlan: () => household }));
vi.mock('@/features/profile', () => ({ useProfile: () => profile }));
vi.mock('@/features/investment-api/hooks/use-publish-views', () => ({
  usePublishViews: () => ({ mutate: mutateViews }),
}));
vi.mock('@/features/investment-api/lib/view-planning', () => ({
  buildPlanningView: (input: { birthYear?: number | null }) =>
    buildPlanningView(input),
}));

// The cashflow view publisher.
let salary: Query;
const buildCashflowView = vi.fn(
  (input: { now: Date; salary?: unknown; expenses?: unknown }) =>
    input.salary === undefined && input.expenses === undefined
      ? null
      : {
          v: 1,
          as_of: input.now.toISOString().slice(0, 10),
          owed_to_me: Array.isArray(input.salary) ? input.salary.length : 0,
        }
);
// The tax view reads the salary page's stats hook and the saved reliefs.
type Stats = { currentYear: number; ready: boolean };
let ytdStats: Stats;
let taxReliefs: Query;
const useSalaryYtdStats = vi.fn(
  (_records: unknown, _profile: unknown) => ytdStats
);
const useTaxReliefs = vi.fn((_year: number) => taxReliefs);
vi.mock('@/features/salary', () => ({
  useSalaryRecords: () => salary,
  useSalaryYtdStats: (records: unknown, source: unknown) =>
    useSalaryYtdStats(records, source),
  useTaxReliefs: (year: number) => useTaxReliefs(year),
}));
vi.mock('@/features/investment-api/lib/view-cashflow', () => ({
  singaporeToday: (now = new Date()) =>
    new Date(now.getTime() + 8 * 3600 * 1000).toISOString().slice(0, 10),
  buildCashflowView: (input: {
    now: Date;
    salary?: unknown;
    expenses?: unknown;
  }) => buildCashflowView(input),
}));

const buildPortfolioView = vi.fn(
  (input: { now: Date; trades?: unknown[]; dividends?: unknown[] }) =>
    input.trades === undefined
      ? null
      : {
          v: 1,
          as_of: input.now.toISOString().slice(0, 10),
          markets: {
            sg: {
              cost: input.trades.length,
              realised: input.dividends?.length ?? -1,
            },
          },
        }
);
vi.mock('@/features/investment-api/lib/view-portfolio', () => ({
  buildPortfolioView: (input: {
    now: Date;
    trades?: unknown[];
    dividends?: unknown[];
  }) => buildPortfolioView(input),
  buildByClass: (snapshots: { id?: string }[]) => snapshots.at(-1)?.id ?? null,
}));

type TaxInput = {
  today: string;
  stats: Stats;
  salaryLoaded: boolean;
  reliefs?: unknown;
};
const buildTaxView = vi.fn((input: TaxInput) =>
  input.stats.ready
    ? {
        v: 1,
        as_of: input.today,
        income_year: 2026,
        ya: 2027,
        estimate: true,
        income_ytd: input.salaryLoaded ? { months_recorded: 11 } : undefined,
      }
    : null
);
vi.mock('@/features/investment-api/lib/view-tax', () => ({
  buildTaxView: (input: TaxInput) => buildTaxView(input),
}));

const { usePublishSummaryOnUnlock } =
  await import('@/features/investment-api/hooks/use-publish-on-unlock');

beforeEach(() => {
  mutate.mockClear();
  mutateViews.mockClear();
  buildPlanningView.mockClear();
  buildCashflowView.mockClear();
  buildPortfolioView.mockClear();
  buildTaxView.mockClear();
  useSalaryYtdStats.mockClear();
  useTaxReliefs.mockClear();
  ytdStats = { currentYear: 2026, ready: false };
  taxReliefs = loading;
  useStockPrices.mockClear();
  dividends = loading;
  prices = loading;
  fxQuery = { ...settled(1.35), dataUpdatedAt: 0 };
  salary = loading;
  viewsResult = 1;
  household = loading;
  profile = loading;
  publishedResult = 1;
  snapshots = { data: [{ entries: [] }] };
  settings = { isSuccess: true, data: null };
  expenses = { data: [] };
  recentMonthsWithSpend = 3;
  window.localStorage.clear();
  budgets = makeBudgets(2000);
  trades = { isSuccess: true, isError: false, data: [] };
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('usePublishSummaryOnUnlock', () => {
  beforeEach(() => {
    household = settled({ state: 'none', goals: [] });
    profile = settled({ birthYear: 1995 });
    salary = settled([]);
    snapshots = settled([{ entries: [] }]) as typeof snapshots;
    expenses = settled([]) as typeof expenses;
  });

  it('publishes the derived surplus once, even across re-renders', () => {
    const { rerender } = renderHook(() => usePublishSummaryOnUnlock('u1'));
    rerender();
    rerender();
    expect(mutate).toHaveBeenCalledTimes(1);
    expect(mutate.mock.calls[0]?.[0]).toEqual({
      surplus: 4321,
      investable: investableFor(2000),
      holdings: [],
    });
  });

  it('sends only ticker, market and shares for each position', () => {
    prices = settled({});
    trades = {
      isSuccess: true,
      isError: false,
      data: [{ ticker: 'VWRA', shares: 2.5 }],
    };
    renderHook(() => usePublishSummaryOnUnlock('u1'));
    expect(mutate.mock.calls[0]?.[0]).toEqual({
      surplus: 4321,
      investable: investableFor(2000),
      holdings: [{ ticker: 'VWRA', market: 'US', shares: 2.5 }],
    });
  });

  it('omits holdings when trades failed to load', () => {
    trades = { isSuccess: false, isError: true, data: undefined };
    renderHook(() => usePublishSummaryOnUnlock('u1'));
    expect(mutate).toHaveBeenCalledTimes(1);
    expect(mutate.mock.calls[0]?.[0]).toEqual({
      surplus: 4321,
      investable: investableFor(2000),
      holdings: undefined,
    });
  });

  it('omits holdings above 50 positions but still publishes the surplus', () => {
    prices = settled({});
    trades = {
      isSuccess: true,
      isError: false,
      data: Array.from({ length: 51 }, (_, i) => ({
        ticker: `T${i}`,
        shares: 1,
      })),
    };
    renderHook(() => usePublishSummaryOnUnlock('u1'));
    expect(mutate).toHaveBeenCalledTimes(1);
    expect(mutate.mock.calls[0]?.[0]).toEqual({
      surplus: 4321,
      investable: investableFor(2000),
      holdings: undefined,
    });
  });

  describe('holds the summary until quotes and the rate settle', () => {
    const held = {
      isSuccess: true,
      isError: false,
      data: [{ ticker: 'VWRA', shares: 2 }],
    };

    it('publishes once, with investable, after quotes and rate land', () => {
      trades = held;
      prices = loading;
      fxQuery = { ...loading, dataUpdatedAt: 0 };
      budgets = null;
      const { rerender } = renderHook(() => usePublishSummaryOnUnlock('u1'));
      expect(mutate).not.toHaveBeenCalled();
      prices = settled({});
      rerender();
      expect(mutate).not.toHaveBeenCalled();
      fxQuery = { ...settled(1.35), dataUpdatedAt: 1 };
      budgets = makeBudgets(2000);
      rerender();
      rerender();
      expect(mutate).toHaveBeenCalledTimes(1);
      expect(mutate.mock.calls[0]?.[0]).toMatchObject({
        investable: investableFor(2000),
      });
    });

    it('publishes once without investable when the quote read fails', () => {
      trades = held;
      prices = loading;
      budgets = null;
      const { rerender } = renderHook(() => usePublishSummaryOnUnlock('u1'));
      expect(mutate).not.toHaveBeenCalled();
      prices = { isSuccess: false, isError: true, data: undefined };
      rerender();
      expect(mutate).toHaveBeenCalledTimes(1);
      const sent = mutate.mock.calls[0]?.[0] as { investable?: unknown };
      expect(sent.investable).toBeUndefined();
    });

    it('does not wait for quotes when there are no holdings', () => {
      prices = loading;
      renderHook(() => usePublishSummaryOnUnlock('u1'));
      expect(mutate).toHaveBeenCalledTimes(1);
    });

    it('publishes once when the rate read fails', () => {
      trades = held;
      prices = settled({});
      fxQuery = {
        isSuccess: false,
        isError: true,
        data: undefined,
        dataUpdatedAt: 0,
      };
      budgets = null;
      const { rerender } = renderHook(() => usePublishSummaryOnUnlock('u1'));
      rerender();
      expect(mutate).toHaveBeenCalledTimes(1);
    });
  });

  it('waits while trades are still loading', () => {
    trades = { isSuccess: false, isError: false, data: undefined };
    renderHook(() => usePublishSummaryOnUnlock('u1'));
    expect(mutate).not.toHaveBeenCalled();
  });

  it.each([
    ['snapshots', () => (snapshots = { data: undefined })],
    ['settings', () => (settings = { isSuccess: false, data: undefined })],
    ['expenses', () => (expenses = { data: undefined })],
    ['empty snapshots', () => (snapshots = { data: [] })],
  ])('does not publish from partial data (%s)', (_name, apply) => {
    apply();
    renderHook(() => usePublishSummaryOnUnlock('u1'));
    expect(mutate).not.toHaveBeenCalled();
  });

  it('publishes after the last input finishes loading', () => {
    expenses = { data: undefined };
    const { rerender } = renderHook(() => usePublishSummaryOnUnlock('u1'));
    expect(mutate).not.toHaveBeenCalled();
    expenses = settled([]) as typeof expenses;
    rerender();
    expect(mutate).toHaveBeenCalledTimes(1);
  });

  it('does not publish when the expenses figure changes, only on the next mount', async () => {
    const { useExpensesOverride } =
      await import('@/features/assets/hooks/use-expenses-override');
    const field = renderHook(() => useExpensesOverride());
    const first = renderHook(() => usePublishSummaryOnUnlock('user-1'));
    expect(mutate).toHaveBeenCalledTimes(1);

    act(() => field.result.current.setOverride(100));
    first.rerender();
    expect(mutate).toHaveBeenCalledTimes(1);

    first.unmount();
    renderHook(() => usePublishSummaryOnUnlock('user-1'));
    expect(mutate).toHaveBeenCalledTimes(2);
    expect(mutate.mock.calls[1]?.[0]).toMatchObject({ surplus: 4221 });
    act(() => field.result.current.setOverride(null));
  });

  it('publishes again after a lock and re-unlock remounts it', () => {
    const first = renderHook(() => usePublishSummaryOnUnlock('u1'));
    first.unmount();
    renderHook(() => usePublishSummaryOnUnlock('u1'));
    expect(mutate).toHaveBeenCalledTimes(2);
  });

  it('publishes again for a different user', () => {
    let userId = 'u1';
    const { rerender } = renderHook(() => usePublishSummaryOnUnlock(userId));
    userId = 'u2';
    rerender();
    expect(mutate).toHaveBeenCalledTimes(2);
  });

  it('publishes without a weekly budget and omits investable until the planner loads', () => {
    budgets = null;
    const { rerender } = renderHook(() => usePublishSummaryOnUnlock('u1'));
    expect(mutate).toHaveBeenCalledTimes(1);
    expect(mutate.mock.calls[0]?.[0]).toEqual({
      surplus: 4321,
      investable: undefined,
      holdings: [],
    });
    budgets = makeBudgets(2000);
    rerender();
    expect(mutate).toHaveBeenCalledTimes(2);
    expect(mutate.mock.calls[1]?.[0]).toHaveProperty(
      'investable',
      investableFor(2000)
    );
  });

  it('omits investable when a figure is not a usable number', () => {
    budgets = makeBudgets(Number.NaN);
    renderHook(() => usePublishSummaryOnUnlock('u1'));
    expect(mutate.mock.calls[0]?.[0]).toHaveProperty('investable', undefined);
  });

  it('publishes again when the investable figures change', () => {
    const { rerender } = renderHook(() => usePublishSummaryOnUnlock('u1'));
    budgets = makeBudgets(2100);
    rerender();
    expect(mutate).toHaveBeenCalledTimes(2);
    rerender();
    expect(mutate).toHaveBeenCalledTimes(2);
  });

  it('publishes again when the holdings change', () => {
    const { rerender } = renderHook(() => usePublishSummaryOnUnlock('u1'));
    prices = settled({});
    trades = {
      isSuccess: true,
      isError: false,
      data: [{ ticker: 'VWRA', shares: 1 }],
    };
    rerender();
    expect(mutate).toHaveBeenCalledTimes(2);
  });

  it('does not remember a publish that sealed for nobody', () => {
    publishedResult = 0;
    const { rerender } = renderHook(() => usePublishSummaryOnUnlock('u1'));
    expect(mutate).toHaveBeenCalledTimes(1);
    publishedResult = 1;
    budgets = makeBudgets(2100);
    rerender();
    expect(mutate).toHaveBeenCalledTimes(2);
    budgets = makeBudgets(2100);
    rerender();
    expect(mutate).toHaveBeenCalledTimes(2);
  });

  it('publishes again once the day rolls over', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-28T23:50:00Z'));
    renderHook(() => usePublishSummaryOnUnlock('u1'));
    expect(mutate).toHaveBeenCalledTimes(1);
    vi.setSystemTime(new Date('2026-11-29T00:05:00Z'));
    act(() => {
      vi.advanceTimersByTime(10 * 60 * 1000);
    });
    expect(mutate).toHaveBeenCalledTimes(2);
  });
});

describe('usePublishSummaryOnUnlock: expenses choice', () => {
  beforeEach(() => {
    household = settled({ state: 'none', goals: [] });
    profile = settled({ birthYear: 1995 });
    salary = settled([]);
    snapshots = settled([{ entries: [] }]) as typeof snapshots;
    expenses = settled([]) as typeof expenses;
    dividends = settled([]);
  });

  it.each([
    ['nothing stored', null, 3, null],
    ['a stored figure', '100', 3, 100],
    ['the 3-month average', 'avg3', 3, 800],
    ['a 3-month average with an empty month', 'avg3', 2, null],
  ])(
    'publishes the surplus and views from one figure for %s',
    (_label, stored, monthsWithSpend, override) => {
      if (stored !== null)
        window.localStorage.setItem('fynfo:planner-expenses-override', stored);
      recentMonthsWithSpend = monthsWithSpend;
      renderHook(() => usePublishSummaryOnUnlock('u1'));

      expect(mutate.mock.calls[0]?.[0]).toMatchObject({
        surplus: 4321 - (override ?? 0),
      });
      const figures = { averageExpense: 1000, override };
      expect(buildPlanningView.mock.calls.at(-1)?.[0]).toMatchObject({
        reserves: figures,
      });
      expect(buildPortfolioView.mock.calls.at(-1)?.[0]).toMatchObject(figures);
    }
  );
});

describe('usePublishSummaryOnUnlock: planning view (spec 215)', () => {
  function settleAll() {
    snapshots = settled([{ entries: [] }]) as typeof snapshots;
    settings = settled(null) as typeof settings;
    expenses = settled([]) as typeof expenses;
    household = settled({ state: 'none', goals: [] });
    profile = settled({ birthYear: 1995 });
  }

  it('waits until every planning input has settled', () => {
    settleAll();
    profile = loading;
    const { rerender } = renderHook(() => usePublishSummaryOnUnlock('u1'));
    expect(buildPlanningView).not.toHaveBeenCalled();
    expect(mutateViews).not.toHaveBeenCalled();
    profile = settled({ birthYear: 1995 });
    rerender();
    expect(mutateViews).toHaveBeenCalledTimes(1);
    expect(mutateViews.mock.calls[0]?.[0]).toEqual({
      planning: { v: 1, as_of: '2026-12-12', birth_year: 1995 },
    });
  });

  it('treats a failed read as settled and passes it as unknown', () => {
    settleAll();
    household = { isSuccess: false, isError: true, data: undefined };
    profile = { isSuccess: false, isError: true, data: undefined };
    renderHook(() => usePublishSummaryOnUnlock('u1'));
    const input = buildPlanningView.mock.calls.at(-1)?.[0] as {
      household?: unknown;
      birthYear?: unknown;
      reserves?: unknown;
    };
    expect(input.household).toBeUndefined();
    expect(input.birthYear).toBeUndefined();
    expect(input.reserves).toEqual({
      snapshots: [{ entries: [] }],
      settings: null,
      averageExpense: 1000,
      override: null,
    });
    // The mocked builder returns null without a birth year, so nothing is sent.
    expect(mutateViews).not.toHaveBeenCalled();
  });

  it('publishes once per distinct view and retries a publish that sealed for nobody', () => {
    settleAll();
    viewsResult = 0;
    const { rerender } = renderHook(() => usePublishSummaryOnUnlock('u1'));
    expect(mutateViews).toHaveBeenCalledTimes(1);
    viewsResult = 1;
    profile = settled({ birthYear: 1996 });
    rerender();
    expect(mutateViews).toHaveBeenCalledTimes(2);
    rerender();
    expect(mutateViews).toHaveBeenCalledTimes(2);
  });

  it('publishes the summary independently of the view', () => {
    settleAll();
    salary = settled([]);
    renderHook(() => usePublishSummaryOnUnlock('u1'));
    expect(mutate).toHaveBeenCalledTimes(1);
    expect(mutateViews).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['household', () => (household = loading)],
    ['profile', () => (profile = loading)],
    ['salary', () => (salary = loading)],
  ])(
    'holds the summary while %s is still pending, without throwing',
    (_n, apply) => {
      apply();
      const { rerender } = renderHook(() => usePublishSummaryOnUnlock('u1'));
      rerender();
      expect(mutate).not.toHaveBeenCalled();
    }
  );

  it('publishes the summary and each view once while inputs settle one after another', () => {
    snapshots = loading as unknown as typeof snapshots;
    settings = { isSuccess: false, data: undefined };
    expenses = loading as unknown as typeof expenses;
    trades = { isSuccess: false, isError: false, data: undefined };
    household = loading;
    profile = loading;
    salary = loading;
    const { rerender } = renderHook(() => usePublishSummaryOnUnlock('u1'));
    const steps: (() => void)[] = [
      () => (snapshots = settled([{ entries: [] }]) as typeof snapshots),
      () => (settings = settled(null) as typeof settings),
      () => (expenses = settled([]) as typeof expenses),
      () => (trades = { isSuccess: true, isError: false, data: [] }),
      () => (household = settled({ state: 'none', goals: [] })),
      () => (profile = settled({ birthYear: 1995 })),
      () => (salary = settled([])),
    ];
    for (const step of steps) {
      step();
      rerender();
    }
    rerender();
    expect(mutate).toHaveBeenCalledTimes(1);
    expect(
      mutateViews.mock.calls.map(([input]) => Object.keys(input as object)[0])
    ).toEqual(expect.arrayContaining(['planning', 'cashflow']));
    expect(mutateViews).toHaveBeenCalledTimes(
      new Set(
        mutateViews.mock.calls.map(([input]) => Object.keys(input as object)[0])
      ).size
    );
  });
});

describe('usePublishSummaryOnUnlock: cashflow view (spec 216)', () => {
  function settleCashflow() {
    expenses = settled([]) as typeof expenses;
    household = settled({ state: 'none', goals: [] });
    salary = settled([{ id: '2026-11' }]);
  }
  const cashflowCalls = () =>
    mutateViews.mock.calls.filter(
      (call) => (call[0] as { cashflow?: unknown }).cashflow !== undefined
    );

  it('waits until salary, expenses and the household plan have settled', () => {
    settleCashflow();
    household = loading;
    const { rerender } = renderHook(() => usePublishSummaryOnUnlock('u1'));
    expect(buildCashflowView).not.toHaveBeenCalled();
    expect(cashflowCalls()).toHaveLength(0);
    household = settled({ state: 'none', goals: [] });
    rerender();
    expect(cashflowCalls()).toHaveLength(1);
    expect(cashflowCalls()[0]?.[0]).toEqual({
      cashflow: expect.objectContaining({ v: 1, owed_to_me: 1 }),
    });
  });

  it('passes a failed read as unknown', () => {
    settleCashflow();
    salary = { isSuccess: false, isError: true, data: undefined };
    household = { isSuccess: false, isError: true, data: undefined };
    renderHook(() => usePublishSummaryOnUnlock('u1'));
    const input = buildCashflowView.mock.calls.at(-1)?.[0] as {
      salary?: unknown;
      expenses?: unknown;
      household?: unknown;
    };
    expect(input.salary).toBeUndefined();
    expect(input.household).toBeUndefined();
    expect(input.expenses).toEqual([]);
    expect(cashflowCalls()).toHaveLength(1);
  });

  it('builds on the Singapore calendar day', () => {
    vi.useFakeTimers();
    // 20:00 UTC is already the next day in Singapore.
    vi.setSystemTime(new Date('2026-11-30T20:00:00Z'));
    settleCashflow();
    renderHook(() => usePublishSummaryOnUnlock('u1'));
    const input = buildCashflowView.mock.calls.at(-1)?.[0] as { now: Date };
    expect(input.now.toISOString()).toBe('2026-12-01T04:00:00.000Z');
  });

  it('publishes cashflow and planning separately, each once', () => {
    settleCashflow();
    snapshots = settled([{ entries: [] }]) as typeof snapshots;
    settings = settled(null) as typeof settings;
    profile = settled({ birthYear: 1995 });
    const { rerender } = renderHook(() => usePublishSummaryOnUnlock('u1'));
    expect(mutateViews).toHaveBeenCalledTimes(2);
    expect(
      mutateViews.mock.calls.map((call) => Object.keys(call[0] as object))
    ).toEqual(expect.arrayContaining([['planning'], ['cashflow']]));
    // A planning change republishes planning only.
    profile = settled({ birthYear: 1996 });
    rerender();
    expect(mutateViews).toHaveBeenCalledTimes(3);
    expect(Object.keys(mutateViews.mock.calls[2]?.[0] as object)).toEqual([
      'planning',
    ]);
    // A cashflow change republishes cashflow only.
    salary = settled([{ id: '2026-10' }, { id: '2026-11' }]);
    rerender();
    expect(mutateViews).toHaveBeenCalledTimes(4);
    expect(Object.keys(mutateViews.mock.calls[3]?.[0] as object)).toEqual([
      'cashflow',
    ]);
    rerender();
    expect(mutateViews).toHaveBeenCalledTimes(4);
  });

  it('retries a cashflow publish that sealed for nobody once its view changes', () => {
    settleCashflow();
    viewsResult = 0;
    const { rerender } = renderHook(() => usePublishSummaryOnUnlock('u1'));
    expect(cashflowCalls()).toHaveLength(1);
    viewsResult = 1;
    salary = settled([{ id: '2026-10' }, { id: '2026-11' }]);
    rerender();
    expect(cashflowCalls()).toHaveLength(2);
    rerender();
    expect(cashflowCalls()).toHaveLength(2);
  });

  it('holds the summary and builds no cashflow until its inputs have settled', () => {
    renderHook(() => usePublishSummaryOnUnlock('u1'));
    expect(mutate).not.toHaveBeenCalled();
    expect(buildCashflowView).not.toHaveBeenCalled();
  });
});

describe('usePublishSummaryOnUnlock: portfolio view (spec 217)', () => {
  const FX_AT = Date.parse('2026-12-12T01:00:00Z');
  function settlePortfolio() {
    trades = {
      isSuccess: true,
      isError: false,
      data: [{ ticker: 'VOO', shares: 2 }],
    };
    dividends = settled([]);
    prices = settled({ VOO: { price: 500, currency: 'USD' } });
    fxQuery = { ...settled(1.35), dataUpdatedAt: FX_AT };
    snapshots = settled([{ id: '2026-11', entries: [] }]) as typeof snapshots;
    expenses = settled([]) as typeof expenses;
  }
  const portfolioCalls = () =>
    mutateViews.mock.calls.filter(
      (call) => (call[0] as { portfolio?: unknown }).portfolio !== undefined
    );
  const lastInput = () =>
    buildPortfolioView.mock.calls.at(-1)?.[0] as {
      now: Date;
      trades?: unknown;
      prices?: unknown;
      fx?: unknown;
      dividends?: unknown;
      snapshots?: unknown;
      averageExpense?: number;
      override: number | null;
    };

  it('waits for trades, dividends, quotes, the rate, snapshots and expenses', () => {
    settlePortfolio();
    prices = loading;
    const { rerender } = renderHook(() => usePublishSummaryOnUnlock('u1'));
    expect(buildPortfolioView).not.toHaveBeenCalled();
    expect(portfolioCalls()).toHaveLength(0);
    // Quotes are fetched for the held tickers with their markets.
    expect(useStockPrices).toHaveBeenLastCalledWith(['VOO'], { VOO: 'US' });
    prices = settled({ VOO: { price: 500, currency: 'USD' } });
    rerender();
    expect(portfolioCalls()).toHaveLength(1);
    expect(lastInput()).toMatchObject({
      prices: { VOO: { price: 500, currency: 'USD' } },
      fx: { usdSgd: 1.35, fetchedAt: '2026-12-12T01:00:00.000Z' },
      dividends: [],
      snapshots: [{ id: '2026-11', entries: [] }],
      averageExpense: 1000,
      override: null,
    });
  });

  it('publishes with quotes and the rate left out when their reads fail', () => {
    settlePortfolio();
    prices = { isSuccess: false, isError: true, data: undefined };
    fxQuery = {
      isSuccess: false,
      isError: true,
      data: undefined,
      dataUpdatedAt: 0,
    };
    renderHook(() => usePublishSummaryOnUnlock('u1'));
    expect(lastInput().prices).toBeUndefined();
    expect(lastInput().fx).toBeUndefined();
    expect(portfolioCalls()).toHaveLength(1);
  });

  it('does not wait for quotes when nothing is held', () => {
    settlePortfolio();
    trades = { isSuccess: true, isError: false, data: [] };
    prices = loading;
    renderHook(() => usePublishSummaryOnUnlock('u1'));
    expect(portfolioCalls()).toHaveLength(1);
  });

  it('does not republish on a quote or rate refresh, only when trades or dividends change', () => {
    settlePortfolio();
    const { rerender } = renderHook(() => usePublishSummaryOnUnlock('u1'));
    expect(portfolioCalls()).toHaveLength(1);
    prices = settled({ VOO: { price: 501, currency: 'USD' } });
    fxQuery = { ...settled(1.36), dataUpdatedAt: FX_AT + 300_000 };
    rerender();
    expect(portfolioCalls()).toHaveLength(1);
    dividends = settled([{ ticker: 'VOO', amount: 3 }]);
    rerender();
    expect(portfolioCalls()).toHaveLength(2);
    // The view sent is built from the latest quotes.
    expect(lastInput().prices).toEqual({
      VOO: { price: 501, currency: 'USD' },
    });
    trades = {
      isSuccess: true,
      isError: false,
      data: [{ ticker: 'VOO', shares: 3 }],
    };
    rerender();
    expect(portfolioCalls()).toHaveLength(3);
    rerender();
    expect(portfolioCalls()).toHaveLength(3);
  });

  it('republishes when a failed quote or rate read recovers', () => {
    settlePortfolio();
    fxQuery = {
      isSuccess: false,
      isError: true,
      data: undefined,
      dataUpdatedAt: 0,
    };
    const { rerender } = renderHook(() => usePublishSummaryOnUnlock('u1'));
    expect(portfolioCalls()).toHaveLength(1);
    fxQuery = { ...settled(1.35), dataUpdatedAt: FX_AT };
    rerender();
    expect(portfolioCalls()).toHaveLength(2);
  });

  it('republishes once the day rolls over', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-12T23:55:00Z'));
    settlePortfolio();
    renderHook(() => usePublishSummaryOnUnlock('u1'));
    expect(portfolioCalls()).toHaveLength(1);
    act(() => {
      vi.setSystemTime(new Date('2026-12-13T00:05:00Z'));
      vi.advanceTimersByTime(10 * 60 * 1000);
    });
    expect(portfolioCalls()).toHaveLength(2);
    expect(lastInput().now.toISOString()).toBe('2026-12-13T00:00:00.000Z');
  });

  it('publishes portfolio on its own and retries one that sealed for nobody', () => {
    settlePortfolio();
    viewsResult = 0;
    const { rerender } = renderHook(() => usePublishSummaryOnUnlock('u1'));
    expect(portfolioCalls()).toHaveLength(1);
    expect(Object.keys(portfolioCalls()[0]?.[0] as object)).toEqual([
      'portfolio',
    ]);
    viewsResult = 1;
    dividends = settled([{ ticker: 'VOO', amount: 3 }]);
    rerender();
    expect(portfolioCalls()).toHaveLength(2);
    rerender();
    expect(portfolioCalls()).toHaveLength(2);
  });

  it('does not publish when the trades read failed', () => {
    settlePortfolio();
    trades = { isSuccess: false, isError: true, data: undefined };
    renderHook(() => usePublishSummaryOnUnlock('u1'));
    expect(lastInput().trades).toBeUndefined();
    expect(portfolioCalls()).toHaveLength(0);
  });
});

describe('usePublishSummaryOnUnlock: tax view (spec 218)', () => {
  const RECORDS = [{ id: '2026-11' }];
  function settleTax() {
    salary = settled(RECORDS);
    profile = settled({ birthYear: 1990 });
    taxReliefs = settled([{ reliefKey: 'srs', amount: 1000 }]);
    ytdStats = { currentYear: 2026, ready: true };
  }
  const taxCalls = () =>
    mutateViews.mock.calls.filter(
      (call) => (call[0] as { tax?: unknown }).tax !== undefined
    );
  const lastInput = () => buildTaxView.mock.calls.at(-1)?.[0] as TaxInput;

  it('passes the salary records and the profile to the salary page hook, and reads its year', () => {
    settleTax();
    renderHook(() => usePublishSummaryOnUnlock('u1'));
    expect(useSalaryYtdStats).toHaveBeenLastCalledWith(RECORDS, profile);
    expect(useTaxReliefs).toHaveBeenLastCalledWith(2026);
    expect(lastInput()).toEqual({
      today: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      stats: ytdStats,
      salaryLoaded: true,
      reliefs: [{ reliefKey: 'srs', amount: 1000 }],
    });
    expect(taxCalls()).toHaveLength(1);
  });

  it('waits for the salary records to settle', () => {
    settleTax();
    salary = loading;
    const { rerender } = renderHook(() => usePublishSummaryOnUnlock('u1'));
    expect(buildTaxView).not.toHaveBeenCalled();
    expect(taxCalls()).toHaveLength(0);
    salary = settled(RECORDS);
    rerender();
    expect(taxCalls()).toHaveLength(1);
  });

  it('passes a failed salary read as no records and not loaded, and failed reliefs as unknown', () => {
    settleTax();
    salary = { isSuccess: false, isError: true, data: undefined };
    taxReliefs = { isSuccess: false, isError: true, data: undefined };
    renderHook(() => usePublishSummaryOnUnlock('u1'));
    expect(useSalaryYtdStats).toHaveBeenLastCalledWith([], profile);
    expect(lastInput().salaryLoaded).toBe(false);
    expect(lastInput().reliefs).toBeUndefined();
    expect(taxCalls()).toHaveLength(1);
  });

  it('does not publish while the builder is still waiting for the profile or reliefs', () => {
    settleTax();
    ytdStats = { currentYear: 2026, ready: false };
    renderHook(() => usePublishSummaryOnUnlock('u1'));
    expect(buildTaxView).toHaveBeenCalled();
    expect(taxCalls()).toHaveLength(0);
  });

  it('builds on the Singapore day and republishes when it rolls over', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-12T15:55:00Z'));
    settleTax();
    const { rerender } = renderHook(() => usePublishSummaryOnUnlock('u1'));
    expect(lastInput().today).toBe('2026-12-12');
    expect(taxCalls()).toHaveLength(1);
    rerender();
    expect(taxCalls()).toHaveLength(1);
    act(() => {
      vi.setSystemTime(new Date('2026-12-12T16:05:00Z'));
      vi.advanceTimersByTime(10 * 60 * 1000);
    });
    expect(lastInput().today).toBe('2026-12-13');
    expect(taxCalls()).toHaveLength(2);
  });

  it('publishes tax on its own and retries one that sealed for nobody', () => {
    settleTax();
    viewsResult = 0;
    const { rerender } = renderHook(() => usePublishSummaryOnUnlock('u1'));
    expect(taxCalls()).toHaveLength(1);
    expect(Object.keys(taxCalls()[0]?.[0] as object)).toEqual(['tax']);
    viewsResult = 1;
    salary = { isSuccess: false, isError: true, data: undefined };
    rerender();
    expect(taxCalls()).toHaveLength(2);
    rerender();
    expect(taxCalls()).toHaveLength(2);
  });
});

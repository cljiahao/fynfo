import { computeDividendCoverage } from '@/features/assets';
import {
  averageMonthlyTTM,
  buildCashFlows,
  computeHoldings,
  dividendSummary,
  forwardEstimate,
  investedBasis,
  marketValue,
  realisedPnl,
  trailingTwelveMonthChange,
  verifiedIRR,
  type DividendData,
  type EquityTradeData,
  type ValuationQuote,
} from '@/features/equity';
import { toPublishedHoldings } from '@/features/investment-api/lib/publish-holdings';
import {
  buildPortfolioView,
  PORTFOLIO_MAX_PLAINTEXT_BYTES,
  PORTFOLIO_MAX_POSITIONS,
  portfolioViewSchema,
  type PortfolioInputs,
} from '@/features/investment-api/lib/view-portfolio';
import { generateJournalKeyPair, open, seal } from '@/lib/sealed-box';
import { describe, expect, it } from 'vitest';

const NOW = new Date('2026-12-12T00:00:00Z');
const AS_OF = '2026-12-12';
const RATE = 1.35;
const FX = { usdSgd: RATE, fetchedAt: '2026-12-12T00:00:00.000Z' };
const QUOTE_AT = '2026-12-11T21:00:00.000Z';

function trade(
  over: Partial<EquityTradeData> &
    Pick<EquityTradeData, 'ticker' | 'action' | 'shares' | 'price'>
): EquityTradeData {
  return { date: '2024-03-01', broker: 'test', fees: 0, ...over };
}

const TRADES: EquityTradeData[] = [
  trade({
    ticker: 'D05',
    market: 'SG',
    action: 'buy',
    shares: 100,
    price: 30,
    fees: 25,
    date: '2023-01-10',
  }),
  trade({
    ticker: 'D05',
    market: 'SG',
    action: 'sell',
    shares: 20,
    price: 38,
    fees: 10,
    date: '2025-06-01',
  }),
  trade({
    ticker: 'ES3',
    market: 'SG',
    action: 'buy',
    shares: 50,
    price: 3.4,
    fees: 1,
    date: '2024-04-01',
  }),
  trade({
    ticker: 'VOO',
    market: 'US',
    action: 'buy',
    shares: 4,
    price: 400,
    fees: 1,
    date: '2023-05-01',
  }),
];

function quote(price: number, currency: string, asOf = QUOTE_AT) {
  return { price, currency, asOf };
}

const PRICES: Record<string, ValuationQuote> = {
  D05: quote(40, 'SGD', '2026-12-11T09:00:00.000Z'),
  ES3: quote(4, 'SGD'),
  VOO: quote(550, 'USD'),
};

const DIVIDENDS: DividendData[] = [
  { ticker: 'D05', amount: 120, currency: 'SGD', date: '2026-04-20' },
  { ticker: 'D05', amount: 100, currency: 'SGD', date: '2025-04-20' },
  { ticker: 'VOO', amount: 20, currency: 'USD', date: '2026-09-30' },
  { ticker: 'OLD', amount: 500, currency: 'SGD', date: '2026-02-01' },
];

function inputs(over: Partial<PortfolioInputs> = {}): PortfolioInputs {
  return {
    now: NOW,
    trades: TRADES,
    prices: PRICES,
    fx: FX,
    dividends: DIVIDENDS,
    snapshots: [
      { id: '2026-10', entries: [] },
      {
        id: '2026-11',
        entries: [
          { category: 'stocks', account: 'CDP', amount: 5000 },
          { category: 'etf', account: 'IBKR', amount: 3000 },
          { category: 'crypto', account: 'Coinbase', amount: 200 },
          { category: 'savings', account: 'DBS', amount: 9999 },
        ],
      },
    ],
    averageExpense: 2_345.6,
    override: null,
    ...over,
  };
}

/** What the equity page's cards compute for one market. */
function pageFigures(
  trades: EquityTradeData[],
  prices: Record<string, ValuationQuote>,
  market: 'SG' | 'US'
) {
  const rows = computeHoldings(trades).filter((h) => h.market === market);
  const invested = investedBasis(rows);
  const value = marketValue(rows, prices);
  const flows =
    value === null ? [] : buildCashFlows(trades, rows, prices, market, NOW);
  return {
    invested,
    value,
    pnl: value === null || invested === null ? null : value - invested,
    annualised: verifiedIRR(flows),
  };
}

describe('buildPortfolioView (spec 217)', () => {
  it('is null until the trades have loaded', () => {
    expect(buildPortfolioView(inputs({ trades: undefined }))).toBeNull();
  });

  it('matches the equity page per market: cost, value, unrealised and MWR', () => {
    const view = buildPortfolioView(inputs());
    expect(portfolioViewSchema.safeParse(view).success).toBe(true);
    for (const market of ['SG', 'US'] as const) {
      const page = pageFigures(TRADES, PRICES, market);
      const figures = view?.markets?.[market === 'SG' ? 'sg' : 'us'];
      expect(figures?.cost).toBeCloseTo(page.invested ?? NaN, 2);
      expect(figures?.value).toBeCloseTo(page.value ?? NaN, 2);
      expect(figures?.unrealised).toBeCloseTo(page.pnl ?? NaN, 2);
      expect(page.annualised).not.toBeNull();
      expect(figures?.mwr_pct).toBeCloseTo(page.annualised ?? NaN, 2);
      expect(figures?.realised).toBeCloseTo(
        realisedPnl(TRADES)[market].realised,
        2
      );
    }
    // D05: avg cost 30.25, 20 sold at 38 less 10 fees.
    expect(view?.markets?.sg?.realised).toBe(145);
    expect(view?.markets?.us?.realised).toBe(0);
  });

  it('publishes positions in native currency with SGD weights and dividends', () => {
    const view = buildPortfolioView(inputs());
    expect(view?.positions).toEqual([
      {
        ticker: 'D05',
        market: 'SG',
        currency: 'SGD',
        shares: 80,
        avg_cost: 30.25,
        cost: 2420,
        price: 40,
        quote_at: '2026-12-11T09:00:00.000Z',
        value: 3200,
        unrealised: 780,
        weight_pct: expect.any(Number),
        dividends_12m_sgd: 120,
        yield_on_cost_pct: 4.96,
      },
      expect.objectContaining({
        ticker: 'VOO',
        market: 'US',
        currency: 'USD',
        avg_cost: 400.25,
        cost: 1601,
        price: 550,
        value: 2200,
        unrealised: 599,
        dividends_12m_sgd: 27,
        yield_on_cost_pct: 1.25,
      }),
      expect.objectContaining({
        ticker: 'ES3',
        cost: 171,
        value: 200,
        unrealised: 29,
        dividends_12m_sgd: 0,
        yield_on_cost_pct: 0,
      }),
    ]);
    const totalSgd = 3200 + 200 + 2200 * RATE;
    expect(view?.positions?.[0]?.weight_pct).toBeCloseTo(
      (3200 / totalSgd) * 100,
      2
    );
    expect(view?.totals_sgd).toEqual({
      cost: 2420 + 171 + 1601 * RATE,
      value: totalSgd,
      unrealised: Math.round((totalSgd - (2591 + 1601 * RATE)) * 100) / 100,
    });
    expect(view?.allocation?.by_market_pct?.sg).toBeCloseTo(
      (3400 / totalSgd) * 100,
      2
    );
    expect(view?.concentration).toEqual({
      largest_ticker: 'D05',
      largest_pct: Math.round((3200 / totalSgd) * 10_000) / 100,
      top5_pct: 100,
    });
    expect(view?.prices).toEqual({
      oldest_quote_at: '2026-12-11T09:00:00.000Z',
      complete: true,
    });
    expect(view?.fx).toEqual({
      usd_sgd: RATE,
      fetched_at: '2026-12-12T00:00:00.000Z',
    });
  });

  it('labels the class split as the latest snapshot, SGD as entered', () => {
    expect(buildPortfolioView(inputs())?.allocation?.by_class).toEqual({
      as_of: '2026-11',
      stocks: 5000,
      etf: 3000,
      non_equity: 0,
      crypto: 200,
    });
    const noSnapshots = buildPortfolioView(inputs({ snapshots: undefined }));
    expect(noSnapshots?.allocation?.by_class).toBeUndefined();
    expect(noSnapshots?.allocation?.by_market_pct).toBeDefined();
  });

  it('a missing quote drops its market value and marks prices incomplete', () => {
    const view = buildPortfolioView(
      inputs({ prices: { D05: PRICES.D05, VOO: PRICES.VOO } })
    );
    expect(view?.prices).toEqual({ complete: false });
    const es3 = view?.positions?.find((p) => p.ticker === 'ES3');
    expect(es3).toEqual({
      ticker: 'ES3',
      market: 'SG',
      currency: 'SGD',
      shares: 50,
      avg_cost: 3.42,
      cost: 171,
      dividends_12m_sgd: 0,
      yield_on_cost_pct: 0,
    });
    expect(view?.markets?.sg).toEqual({
      cost: 2591,
      realised: 145,
    });
    // The other market is still complete; nothing summed across markets is.
    expect(view?.markets?.us?.value).toBe(2200);
    expect(view?.positions?.find((p) => p.ticker === 'D05')?.value).toBe(3200);
    expect(view?.positions?.every((p) => p.weight_pct === undefined)).toBe(
      true
    );
    expect(view?.totals_sgd).toBeUndefined();
    expect(view?.concentration).toBeUndefined();
    expect(view?.allocation?.by_market_pct).toBeUndefined();
  });

  it('treats a quote in the wrong currency as missing', () => {
    const view = buildPortfolioView(
      inputs({ prices: { ...PRICES, VOO: quote(550, 'SGD') } })
    );
    expect(view?.markets?.us).toEqual({ cost: 1601, realised: 0 });
    const voo = view?.positions?.find((p) => p.ticker === 'VOO');
    expect(voo?.price).toBeUndefined();
    expect(voo?.quote_at).toBeUndefined();
    expect(view?.prices?.complete).toBe(false);
  });

  it('a failed quote read keeps cost and realised but no value', () => {
    const view = buildPortfolioView(inputs({ prices: undefined }));
    expect(view?.markets).toEqual({
      sg: { cost: 2591, realised: 145 },
      us: { cost: 1601, realised: 0 },
    });
    expect(view?.prices).toEqual({ complete: false });
    expect(view?.totals_sgd).toBeUndefined();
  });

  it('without the rate drops every SGD key but keeps native figures', () => {
    const view = buildPortfolioView(inputs({ fx: undefined }));
    expect(view?.fx).toBeUndefined();
    expect(view?.totals_sgd).toBeUndefined();
    expect(view?.concentration).toBeUndefined();
    expect(view?.dividends).toBeUndefined();
    expect(view?.allocation?.by_market_pct).toBeUndefined();
    for (const position of view?.positions ?? []) {
      expect(position.weight_pct).toBeUndefined();
      expect(position.dividends_12m_sgd).toBeUndefined();
      expect(position.yield_on_cost_pct).toBeUndefined();
      expect(position.value).toBeDefined();
    }
    expect(view?.markets?.us?.value).toBe(2200);
    expect(view?.markets?.sg?.mwr_pct).toBeDefined();
    // A rate that is not a usable number counts as no rate.
    expect(
      buildPortfolioView(inputs({ fx: { usdSgd: 0, fetchedAt: AS_OF } }))?.fx
    ).toBeUndefined();
  });

  it('publishes tickers the way the summary does, merging a name with its code', () => {
    const trades = [
      trade({ ticker: 'DBS', action: 'buy', shares: 10, price: 30 }),
      trade({
        ticker: 'D05',
        market: 'SG',
        action: 'buy',
        shares: 30,
        price: 34,
      }),
      trade({ ticker: 'AAPL', action: 'buy', shares: 1, price: 200 }),
    ];
    const view = buildPortfolioView(
      inputs({
        trades,
        prices: {
          DBS: quote(40, 'SGD'),
          D05: quote(40, 'SGD'),
          AAPL: quote(250, 'USD'),
        },
        dividends: [
          { ticker: 'DBS', amount: 10, currency: 'SGD', date: '2026-05-01' },
          { ticker: 'D05', amount: 30, currency: 'SGD', date: '2026-05-01' },
        ],
      })
    );
    const published = toPublishedHoldings(computeHoldings(trades));
    expect(
      view?.positions?.map((p) => ({
        ticker: p.ticker,
        market: p.market,
        shares: p.shares,
      }))
    ).toEqual(published);
    const d05 = view?.positions?.find((p) => p.ticker === 'D05');
    expect(d05).toMatchObject({
      shares: 40,
      cost: 1320,
      avg_cost: 33,
      value: 1600,
      dividends_12m_sgd: 40,
    });
  });

  it('dividend figures equal the dividends tab, coverage uses the summary expense figure', () => {
    const view = buildPortfolioView(inputs());
    const holdings = computeHoldings(TRADES);
    const summary = dividendSummary(DIVIDENDS, RATE, AS_OF);
    const change = trailingTwelveMonthChange(DIVIDENDS, RATE, AS_OF);
    const avg = averageMonthlyTTM(summary.trailing12m);
    const coverage = computeDividendCoverage({
      ttmMonthlyAvg: avg,
      monthlyExpenses: Math.round(2_345.6),
    }).coverage;
    expect(view?.dividends).toEqual({
      ttm_sgd: Math.round(summary.trailing12m * 100) / 100,
      prior_ttm_sgd: Math.round(change.prior * 100) / 100,
      change_pct: Math.round((change.changePct ?? NaN) * 10_000) / 100,
      avg_monthly_sgd: Math.round(avg * 100) / 100,
      forward_sgd:
        Math.round(forwardEstimate(DIVIDENDS, holdings, RATE, AS_OF) * 100) /
        100,
      coverage_pct: Math.round((coverage ?? NaN) * 10_000) / 100,
      monthly_expenses_sgd: 2346,
    });
    // A sold ticker counts towards the trailing total but not the forward estimate.
    expect(view?.dividends?.ttm_sgd).toBe(647);
    expect(view?.dividends?.forward_sgd).toBe(147);
    // The override wins, as it does for the summary.
    expect(
      buildPortfolioView(inputs({ override: 4000 }))?.dividends
        ?.monthly_expenses_sgd
    ).toBe(4000);
    // Unknown expenses leave coverage and the expense figure out.
    const unknown = buildPortfolioView(
      inputs({ averageExpense: undefined })
    )?.dividends;
    expect(unknown?.coverage_pct).toBeUndefined();
    expect(unknown?.monthly_expenses_sgd).toBeUndefined();
    expect(unknown?.ttm_sgd).toBe(647);
    // A failed dividends read leaves the block out.
    expect(
      buildPortfolioView(inputs({ dividends: undefined }))?.dividends
    ).toBeUndefined();
  });

  it('with every position sold keeps realised P&L and an empty position list', () => {
    const trades = [
      trade({ ticker: 'VOO', action: 'buy', shares: 2, price: 100 }),
      trade({
        ticker: 'VOO',
        action: 'sell',
        shares: 2,
        price: 150,
        date: '2025-03-01',
      }),
    ];
    const view = buildPortfolioView(inputs({ trades, prices: {} }));
    expect(view?.positions).toEqual([]);
    expect(view?.markets?.sg).toBeUndefined();
    expect(view?.markets?.us).toMatchObject({
      cost: 0,
      value: 0,
      unrealised: 0,
      realised: 100,
    });
    expect(view?.prices).toBeUndefined();
    expect(view?.concentration).toBeUndefined();
  });
});

describe('portfolio schema (spec 217)', () => {
  const base = { v: 1, as_of: AS_OF };

  it('is strict at every level', () => {
    expect(portfolioViewSchema.safeParse({ ...base, cost: 1 }).success).toBe(
      false
    );
    expect(
      portfolioViewSchema.safeParse({
        ...base,
        markets: { sg: { cost: 1, realised: 0, broker: 'x' } },
      }).success
    ).toBe(false);
    expect(
      portfolioViewSchema.safeParse({
        ...base,
        positions: [
          {
            ticker: 'VOO',
            market: 'US',
            currency: 'USD',
            shares: 1,
            avg_cost: 1,
            cost: 1,
            lots: [],
          },
        ],
      }).success
    ).toBe(false);
  });

  it('bounds money, shares and percentages', () => {
    const market = (over: object) =>
      portfolioViewSchema.safeParse({
        ...base,
        markets: { us: { cost: 1, realised: 0, ...over } },
      }).success;
    expect(market({})).toBe(true);
    expect(market({ cost: 1_000_000_001 })).toBe(false);
    expect(market({ realised: -1_000_000_001 })).toBe(false);
    expect(market({ mwr_pct: -100.01 })).toBe(false);
    expect(market({ mwr_pct: 10_000.01 })).toBe(false);
    expect(market({ mwr_pct: Number.NaN })).toBe(false);
    const position = (over: object) =>
      portfolioViewSchema.safeParse({
        ...base,
        positions: [
          {
            ticker: 'VOO',
            market: 'US',
            currency: 'USD',
            shares: 1,
            avg_cost: 1,
            cost: 1,
            ...over,
          },
        ],
      }).success;
    expect(position({ shares: 0 })).toBe(false);
    expect(position({ ticker: 'X'.repeat(21) })).toBe(false);
    expect(position({ weight_pct: 100.01 })).toBe(false);
    expect(position({ quote_at: 'yesterday' })).toBe(false);
  });

  it('leaves out a percentage past its bounds instead of the whole view', () => {
    const trades = [
      trade({
        ticker: 'VOO',
        action: 'buy',
        shares: 1,
        price: 1,
        date: '2026-12-01',
      }),
    ];
    const view = buildPortfolioView(
      inputs({ trades, prices: { VOO: quote(1000, 'USD') } })
    );
    expect(view?.markets?.us?.value).toBe(1000);
    expect(view?.markets?.us?.mwr_pct).toBeUndefined();
  });
});

describe('portfolio size (spec 217)', () => {
  function book(count: number) {
    const trades: EquityTradeData[] = [];
    const prices: Record<string, ValuationQuote> = {};
    const dividends: DividendData[] = [];
    for (let i = 0; i < count; i++) {
      const ticker = `T${String(i).padStart(3, '0')}${'X'.repeat(16)}`;
      trades.push(
        trade({
          ticker,
          market: 'US',
          action: 'buy',
          shares: 1_234.567_891_23,
          price: 987.654_321_987,
          fees: 12.345_678,
          date: '2020-01-01',
        })
      );
      prices[ticker] = quote(1_234.567_891_234, 'USD');
      dividends.push({
        ticker,
        amount: 1_234.567_891,
        currency: 'USD',
        date: '2026-06-01',
      });
    }
    return { trades, prices, dividends };
  }

  it('100 positions fit the plaintext budget and seal to at most 65,536 characters', () => {
    const view = buildPortfolioView(
      inputs({
        ...book(PORTFOLIO_MAX_POSITIONS),
        fx: { ...FX, usdSgd: 1.351_234_567 },
      })
    );
    expect(view?.positions).toHaveLength(PORTFOLIO_MAX_POSITIONS);
    expect(view?.positions?.every((p) => p.weight_pct !== undefined)).toBe(
      true
    );
    const plaintext = JSON.stringify(view);
    expect(new TextEncoder().encode(plaintext).length).toBeLessThanOrEqual(
      PORTFOLIO_MAX_PLAINTEXT_BYTES
    );
    const pair = generateJournalKeyPair();
    const sealed = seal(pair.publicKey, plaintext);
    expect(sealed.length).toBeLessThanOrEqual(65_536);
    expect(JSON.parse(open(pair.privateKey, sealed).toString())).toEqual(view);
  });

  it('101 positions omit positions and concentration but keep market totals', () => {
    const view = buildPortfolioView(inputs(book(PORTFOLIO_MAX_POSITIONS + 1)));
    expect(view?.positions).toBeUndefined();
    expect(view?.concentration).toBeUndefined();
    expect(view?.markets?.us?.value).toBeDefined();
    expect(view?.totals_sgd).toBeDefined();
  });

  it('a payload at the plaintext budget still seals under the stored limit', () => {
    const pair = generateJournalKeyPair();
    const sealed = seal(
      pair.publicKey,
      'x'.repeat(PORTFOLIO_MAX_PLAINTEXT_BYTES)
    );
    expect(sealed.length).toBeLessThanOrEqual(65_536);
  });
});

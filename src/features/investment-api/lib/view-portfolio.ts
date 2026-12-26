import {
  computeDividendCoverage,
  INVESTMENT_CATEGORIES,
  sumByCategory,
  type SnapshotData,
} from '@/features/assets';
import {
  averageMonthlyTTM,
  buildCashFlows,
  computeHoldings,
  deriveSgxCode,
  dividendSummary,
  forwardEstimate,
  holdingPrice,
  investedBasis,
  marketValue,
  nativeCurrency,
  realisedPnl,
  topTickerShares,
  toSGD,
  trailingTwelveMonthChange,
  validExchangeRate,
  verifiedIRR,
  type DividendData,
  type EquityTradeData,
  type Holding,
  type ValuationQuote,
} from '@/features/equity';
import {
  PORTFOLIO_MAX_PLAINTEXT_BYTES,
  PORTFOLIO_MAX_POSITIONS,
  portfolioViewSchema,
  type PortfolioView,
} from '@/lib/api-v1/view-schemas';
import { round2 as roundMoney } from '@/lib/money';

export {
  PORTFOLIO_MAX_PLAINTEXT_BYTES,
  PORTFOLIO_MAX_POSITIONS,
  portfolioViewSchema,
  type PortfolioView,
} from '@/lib/api-v1/view-schemas';

type Market = 'SG' | 'US';
type Position = NonNullable<PortfolioView['positions']>[number];
type MarketFigures = NonNullable<NonNullable<PortfolioView['markets']>['sg']>;
type Snapshot = Pick<SnapshotData, 'id' | 'entries'>;

const MARKETS: readonly Market[] = ['SG', 'US'];
const shape = portfolioViewSchema.shape;
const positionShape = shape.positions.unwrap().element.shape;

function round2(value: number): number {
  // `|| 0` turns -0 into 0, which JSON cannot tell apart anyway.
  return roundMoney(value) || 0;
}

/** Keeps an optional figure only when it is finite and inside its schema's bounds. */
function bounded<T>(
  schema: { safeParse: (value: unknown) => { success: boolean } },
  value: T | null | undefined
): T | undefined {
  if (value === null || value === undefined) return undefined;
  if (typeof value === 'number' && !Number.isFinite(value)) return undefined;
  return schema.safeParse(value).success ? value : undefined;
}

/** Drops keys whose value is undefined, so absent stays absent in the JSON. */
function defined<T extends object>(value: T): T {
  return Object.fromEntries(
    Object.entries(value).filter(([, v]) => v !== undefined)
  ) as T;
}

export interface PortfolioFx {
  usdSgd: number;
  /** When the rate was read, ISO 8601. */
  fetchedAt: string;
}

interface PositionGroup {
  ticker: string;
  market: Market;
  holdings: Holding[];
}

/** Holdings saved under a name and under its SGX code become one position, as in the summary. */
function groupPositions(holdings: readonly Holding[]): PositionGroup[] {
  const groups = new Map<string, PositionGroup>();
  for (const holding of holdings) {
    const ticker =
      holding.market === 'SG' ? deriveSgxCode(holding.ticker) : holding.ticker;
    const key = `${holding.market}:${ticker}`;
    const group = groups.get(key);
    if (group) group.holdings.push(holding);
    else
      groups.set(key, { ticker, market: holding.market, holdings: [holding] });
  }
  return [...groups.values()];
}

interface PricedGroup {
  group: PositionGroup;
  shares: number;
  cost: number;
  /** Null when any holding in the group lacks a usable quote. */
  value: number | null;
  price: number | null;
  quoteAt: string | null;
}

function priceGroup(
  group: PositionGroup,
  prices: Record<string, ValuationQuote> | undefined
): PricedGroup {
  const shares = group.holdings.reduce((sum, h) => sum + h.shares, 0);
  const cost = group.holdings.reduce(
    (sum, h) => sum + h.avgBuyPrice * h.shares,
    0
  );
  const quotes = group.holdings.map((h) => holdingPrice(h, prices));
  if (quotes.some((price) => price === null))
    return { group, shares, cost, value: null, price: null, quoteAt: null };
  const value = group.holdings.reduce(
    (sum, h, index) => sum + h.shares * (quotes[index] as number),
    0
  );
  const times = group.holdings
    .map((h) => prices?.[h.ticker]?.asOf)
    .filter((time): time is string => Boolean(time))
    .sort();
  return {
    group,
    shares,
    cost,
    value: Number.isFinite(value) ? value : null,
    price: quotes[0],
    quoteAt: times[0] ?? null,
  };
}

/** Per-market figures in native currency, computed exactly as the equity page's cards. */
function buildMarket(
  trades: EquityTradeData[],
  rows: Holding[],
  prices: Record<string, ValuationQuote> | undefined,
  market: Market,
  realised: number,
  now: Date
): MarketFigures | null {
  const cost = investedBasis(rows);
  if (cost === null) return null;
  const value = marketValue(rows, prices);
  const flows =
    value === null
      ? []
      : buildCashFlows(trades, rows, prices ?? {}, market, now);
  const mwr = value === null ? null : verifiedIRR(flows);
  const unrealised =
    value === null || !Number.isFinite(value - cost) ? null : value - cost;
  const figures = defined({
    cost: round2(cost),
    value: value === null ? undefined : round2(value),
    unrealised: unrealised === null ? undefined : round2(unrealised),
    realised: round2(realised),
    mwr_pct: bounded(
      shape.markets.unwrap().shape.sg.unwrap().shape.mwr_pct,
      mwr === null ? null : round2(mwr)
    ),
  });
  return shape.markets.unwrap().shape.sg.unwrap().safeParse(figures).success
    ? figures
    : null;
}

/** The latest snapshot's investment categories, SGD as entered; snapshot data, never live values. */
export function buildByClass(snapshots: readonly Snapshot[]) {
  const latest = snapshots.at(-1);
  if (!latest) return null;
  const totals = Object.fromEntries(
    INVESTMENT_CATEGORIES.map((category) => [
      category,
      round2(sumByCategory(latest.entries, category)),
    ])
  ) as Record<'stocks' | 'etf' | 'non_equity' | 'crypto', number>;
  return { as_of: latest.id, ...totals };
}

export interface PortfolioInputs {
  now: Date;
  /** Undefined while loading or after a failed read. */
  trades?: readonly EquityTradeData[];
  /** Undefined when the quote read failed. Keyed by holding ticker. */
  prices?: Record<string, ValuationQuote>;
  /** Undefined when the rate read failed or the rate is unusable. */
  fx?: PortfolioFx;
  /** Undefined while loading or after a failed read. */
  dividends?: readonly DividendData[];
  /** Oldest first; undefined while loading or after a failed read. */
  snapshots?: readonly Snapshot[];
  /** The summary's recent monthly expense average; undefined when expenses are unknown. */
  averageExpense?: number;
  /** Per-browser expenses override; wins over the average when set. */
  override: number | null;
}

function plaintextBytes(view: PortfolioView): number {
  return new TextEncoder().encode(JSON.stringify(view)).length;
}

function buildDividends(
  input: PortfolioInputs,
  holdings: Holding[],
  rate: number,
  asOf: string
): PortfolioView['dividends'] | null {
  if (!input.dividends) return null;
  const rows = [...input.dividends];
  const summary = dividendSummary(rows, rate, asOf);
  const change = trailingTwelveMonthChange(rows, rate, asOf);
  const avgMonthly = averageMonthlyTTM(summary.trailing12m);
  const forward = forwardEstimate(rows, holdings, rate, asOf);
  const monthlyExpenses =
    input.override ??
    (input.averageExpense === undefined
      ? null
      : Math.round(input.averageExpense));
  const coverage = computeDividendCoverage({
    ttmMonthlyAvg: avgMonthly,
    monthlyExpenses,
  }).coverage;
  const dividendShape = shape.dividends.unwrap().shape;
  const dividends = defined({
    ttm_sgd: round2(summary.trailing12m),
    prior_ttm_sgd: round2(change.prior),
    change_pct: bounded(
      dividendShape.change_pct,
      change.changePct === null ? null : round2(change.changePct * 100)
    ),
    avg_monthly_sgd: round2(avgMonthly),
    forward_sgd: round2(forward),
    coverage_pct: bounded(
      dividendShape.coverage_pct,
      coverage === null ? null : round2(coverage * 100)
    ),
    monthly_expenses_sgd: bounded(
      dividendShape.monthly_expenses_sgd,
      monthlyExpenses
    ),
  });
  return shape.dividends.unwrap().safeParse(dividends).success
    ? dividends
    : null;
}

/**
 * Builds the `portfolio` view from the trade log, quotes, the USD/SGD rate, dividends and the
 * latest snapshot. A missing quote leaves that position's and that market's value out, and no
 * rate leaves every SGD figure out, so a partial total never looks complete. Returns null
 * until the trades have loaded.
 */
export function buildPortfolioView(
  input: PortfolioInputs
): PortfolioView | null {
  if (!input.trades) return null;
  const { now } = input;
  const asOf = now.toISOString().slice(0, 10);
  const trades = [...input.trades];
  const holdings = computeHoldings(trades);
  const prices = input.prices;
  const rate =
    input.fx && validExchangeRate(input.fx.usdSgd) ? input.fx.usdSgd : null;
  const sgd = (amount: number, market: Market) =>
    rate === null ? null : toSGD(amount, nativeCurrency(market), rate);

  // Markets still held or with a sale, in their own currency.
  const realised = realisedPnl(trades);
  const markets: Partial<Record<Market, MarketFigures>> = {};
  for (const market of MARKETS) {
    if (
      !holdings.some((h) => h.market === market) &&
      realised[market].costSold === 0 &&
      realised[market].realised === 0
    )
      continue;
    const rows = holdings.filter((h) => h.market === market);
    const figures = buildMarket(
      trades,
      rows,
      prices,
      market,
      realised[market].realised,
      now
    );
    if (figures) markets[market] = figures;
  }

  // Positions, valued from the same quotes.
  const priced = groupPositions(holdings).map((group) =>
    priceGroup(group, prices)
  );
  const allValued = priced.every((p) => p.value !== null);
  const marketValues = MARKETS.map((market) =>
    marketValue(
      holdings.filter((h) => h.market === market),
      prices
    )
  );
  const totalCostSgd =
    rate === null
      ? null
      : MARKETS.reduce(
          (sum, market) =>
            sum +
            (sgd(
              investedBasis(holdings.filter((h) => h.market === market)) ??
                Number.NaN,
              market
            ) ?? Number.NaN),
          0
        );
  const totalValueSgd =
    rate === null || marketValues.some((v) => v === null)
      ? null
      : MARKETS.reduce(
          (sum, market, index) =>
            sum + (sgd(marketValues[index] as number, market) ?? Number.NaN),
          0
        );
  const totals =
    totalCostSgd !== null &&
    totalValueSgd !== null &&
    Number.isFinite(totalCostSgd) &&
    Number.isFinite(totalValueSgd)
      ? {
          cost: round2(totalCostSgd),
          value: round2(totalValueSgd),
          unrealised: round2(totalValueSgd - totalCostSgd),
        }
      : null;
  const weightBase =
    totals !== null && totalValueSgd !== null && totalValueSgd > 0
      ? totalValueSgd
      : null;

  // Dividends per position: every dividend ticker, so a sold one never hides a held one.
  const tickerDividends =
    rate !== null && input.dividends
      ? new Map(
          topTickerShares(
            [...input.dividends],
            holdings,
            rate,
            asOf,
            Math.max(1, input.dividends.length)
          ).tickers.map((t) => [t.ticker, t.ttm])
        )
      : null;

  const positions: Position[] = priced.map((p) => {
    const { group } = p;
    const valueSgd = p.value === null ? null : sgd(p.value, group.market);
    const costSgd = sgd(p.cost, group.market);
    const dividends12m =
      tickerDividends === null
        ? null
        : group.holdings.reduce(
            (sum, h) =>
              sum + (tickerDividends.get(h.ticker.toUpperCase()) ?? 0),
            0
          );
    return defined({
      ticker: group.ticker,
      market: group.market,
      currency: nativeCurrency(group.market),
      shares: p.shares,
      avg_cost: p.shares > 0 ? p.cost / p.shares : 0,
      cost: round2(p.cost),
      price: bounded(positionShape.price, p.price),
      quote_at: bounded(
        positionShape.quote_at,
        p.price === null ? null : p.quoteAt
      ),
      value: p.value === null ? undefined : round2(p.value),
      unrealised: p.value === null ? undefined : round2(p.value - p.cost),
      weight_pct:
        valueSgd === null || weightBase === null
          ? undefined
          : bounded(
              positionShape.weight_pct,
              round2((valueSgd / weightBase) * 100)
            ),
      dividends_12m_sgd:
        dividends12m === null ? undefined : round2(dividends12m),
      yield_on_cost_pct:
        dividends12m === null || costSgd === null || !(costSgd > 0)
          ? undefined
          : bounded(
              positionShape.yield_on_cost_pct,
              round2((dividends12m / costSgd) * 100)
            ),
    });
  });
  const positionsFit =
    positions.length <= PORTFOLIO_MAX_POSITIONS &&
    shape.positions.unwrap().safeParse(positions).success;

  // Concentration and market split need every position valued in SGD.
  let concentration: PortfolioView['concentration'] | null = null;
  if (
    positionsFit &&
    allValued &&
    weightBase !== null &&
    positions.length > 0
  ) {
    const ranked = priced
      .map((p) => ({
        ticker: p.group.ticker,
        sgd: sgd(p.value as number, p.group.market) as number,
      }))
      .sort((a, b) => b.sgd - a.sgd || a.ticker.localeCompare(b.ticker));
    const top5 = ranked.slice(0, 5).reduce((sum, r) => sum + r.sgd, 0);
    concentration = {
      largest_ticker: ranked[0].ticker,
      largest_pct: round2((ranked[0].sgd / weightBase) * 100),
      top5_pct: round2((top5 / weightBase) * 100),
    };
  }
  const byMarket =
    weightBase === null
      ? undefined
      : {
          sg: round2(
            ((sgd(marketValues[0] as number, 'SG') as number) / weightBase) *
              100
          ),
          us: round2(
            ((sgd(marketValues[1] as number, 'US') as number) / weightBase) *
              100
          ),
        };
  const byClass = input.snapshots ? buildByClass(input.snapshots) : null;
  const allocation = defined({
    by_market_pct: byMarket,
    by_class: byClass ?? undefined,
  });

  const quoteTimes = holdings
    .map((h) => prices?.[h.ticker]?.asOf)
    .filter((time): time is string => Boolean(time));
  const oldest =
    quoteTimes.length === holdings.length && quoteTimes.length > 0
      ? [...quoteTimes].sort()[0]
      : undefined;

  const view: Record<string, unknown> = {
    v: 1,
    as_of: asOf,
    fx:
      rate === null || !input.fx
        ? undefined
        : { usd_sgd: rate, fetched_at: input.fx.fetchedAt },
    prices:
      holdings.length === 0
        ? undefined
        : defined({
            oldest_quote_at: bounded(
              shape.prices.unwrap().shape.oldest_quote_at,
              oldest
            ),
            complete: allValued,
          }),
    positions: positionsFit ? positions : undefined,
    markets:
      Object.keys(markets).length > 0
        ? defined({ sg: markets.SG, us: markets.US })
        : undefined,
    totals_sgd: totals ?? undefined,
    allocation: Object.keys(allocation).length > 0 ? allocation : undefined,
    concentration: concentration ?? undefined,
    dividends:
      rate === null
        ? undefined
        : (buildDividends(input, holdings, rate, asOf) ?? undefined),
  };
  // Each key is checked on its own, so one bad figure leaves only its key out.
  const checked = Object.fromEntries(
    Object.entries(view).filter(
      ([key, value]) =>
        value !== undefined &&
        (key === 'v' ||
          key === 'as_of' ||
          shape[key as keyof typeof shape].safeParse(value).success)
    )
  );
  const parsed = portfolioViewSchema.safeParse(checked);
  if (!parsed.success) return null;
  if (plaintextBytes(parsed.data) <= PORTFOLIO_MAX_PLAINTEXT_BYTES)
    return parsed.data;
  // Positions are the only key whose size grows with the book; drop them before giving up.
  const rest: PortfolioView = { ...parsed.data };
  delete rest.positions;
  delete rest.concentration;
  return plaintextBytes(rest) <= PORTFOLIO_MAX_PLAINTEXT_BYTES ? rest : null;
}

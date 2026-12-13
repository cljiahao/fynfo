import type { EquityTradeData } from '../types';
import { resolveMarket } from './ticker-map';

export interface Holding {
  ticker: string;
  market: 'SG' | 'US';
  shares: number;
  totalBuyShares: number;
  avgBuyPrice: number;
  costBasis: number;
}

/** Ticker -> market lookup so price fetches can derive non-legacy SG symbols. */
export function holdingMarkets(
  holdings: Holding[]
): Record<string, 'SG' | 'US'> {
  return Object.fromEntries(holdings.map((h) => [h.ticker, h.market]));
}

const EPSILON = 1e-9;

/**
 * Cost of the shares still held (average cost x shares) for one market's
 * holdings, so it shares a denominator with unrealised P&L. Null when any
 * input is non-finite.
 */
export function investedBasis(rows: Holding[]): number | null {
  const total = rows.reduce(
    (sum, holding) => sum + holding.avgBuyPrice * holding.shares,
    0
  );
  return Number.isFinite(total) ? total : null;
}

/**
 * Average cost depends on trade order, and callers pass rows in arbitrary
 * order. Same-time buys go first so a sell never runs ahead of the lot it
 * closes; input order is the final tiebreak.
 */
function orderTrades(
  trades: readonly EquityTradeData[]
): readonly EquityTradeData[] {
  const time = (date: string) => Date.parse(date) || 0;
  return trades
    .map((trade, index) => ({ trade, index }))
    .sort(
      (a, b) =>
        time(a.trade.date) - time(b.trade.date) ||
        Number(a.trade.action === 'sell') - Number(b.trade.action === 'sell') ||
        a.index - b.index
    )
    .map(({ trade }) => trade);
}

export function computeHoldings(trades: EquityTradeData[]): Holding[] {
  const map = new Map<
    string,
    {
      shares: number;
      runningShares: number;
      costRemaining: number;
      totalBuyShares: number;
      market: 'SG' | 'US';
    }
  >();

  const ordered = orderTrades(trades);

  for (const t of ordered) {
    const ticker = t.ticker.toUpperCase();
    const existing = map.get(ticker) ?? {
      shares: 0,
      runningShares: 0,
      costRemaining: 0,
      totalBuyShares: 0,
      market: resolveMarket({ ticker, market: t.market }),
    };
    if (t.market) existing.market = t.market;

    if (t.action === 'buy') {
      const cost = t.shares * t.price + t.fees;
      existing.shares += t.shares;
      existing.runningShares += t.shares;
      existing.costRemaining += cost;
      existing.totalBuyShares += t.shares;
    } else {
      // A sale removes its proportional share of cost; sell fees are realised
      // P&L and never change the cost of the shares still held.
      existing.shares -= t.shares;
      if (existing.runningShares > EPSILON) {
        const sold = Math.min(t.shares, existing.runningShares);
        existing.costRemaining -=
          existing.costRemaining * (sold / existing.runningShares);
      }
      existing.runningShares -= t.shares;
      // Float residue from fractional lots must not leave a phantom holding.
      if (existing.runningShares < EPSILON) {
        existing.runningShares = 0;
        existing.costRemaining = 0;
      }
    }

    map.set(ticker, existing);
  }

  return Array.from(map.entries())
    .filter(([, v]) => v.shares > EPSILON)
    .map(([ticker, v]) => {
      // The cost walk clamps at zero shares while `shares` is the plain sum,
      // so cost is spread over the walk's own count.
      const averageCost =
        v.runningShares > EPSILON ? v.costRemaining / v.runningShares : 0;
      return {
        ticker,
        market: v.market,
        shares: v.shares,
        totalBuyShares: v.totalBuyShares,
        avgBuyPrice: averageCost,
        costBasis: averageCost,
      };
    });
}

export interface RealisedPnl {
  /** Sale proceeds less sell fees less the average cost the sales removed. */
  realised: number;
  /** Average cost removed by sales, including float residue cleared at zero shares. */
  costSold: number;
}

/**
 * Lifetime realised P&L per market, in each market's own currency. Replays the
 * same ordered average-cost walk as `computeHoldings`, so the cost still held
 * plus `costSold` equals the cost of every buy. A ticker counts towards the
 * market `computeHoldings` would give it.
 */
export function realisedPnl(
  trades: readonly EquityTradeData[]
): Record<'SG' | 'US', RealisedPnl> {
  const map = new Map<
    string,
    {
      runningShares: number;
      costRemaining: number;
      realised: number;
      costSold: number;
      market: 'SG' | 'US';
    }
  >();

  for (const t of orderTrades(trades)) {
    const ticker = t.ticker.toUpperCase();
    const existing = map.get(ticker) ?? {
      runningShares: 0,
      costRemaining: 0,
      realised: 0,
      costSold: 0,
      market: resolveMarket({ ticker, market: t.market }),
    };
    if (t.market) existing.market = t.market;

    if (t.action === 'buy') {
      existing.runningShares += t.shares;
      existing.costRemaining += t.shares * t.price + t.fees;
    } else {
      let removed = 0;
      if (existing.runningShares > EPSILON) {
        const sold = Math.min(t.shares, existing.runningShares);
        removed = existing.costRemaining * (sold / existing.runningShares);
        existing.costRemaining -= removed;
      }
      existing.runningShares -= t.shares;
      if (existing.runningShares < EPSILON) {
        removed += existing.costRemaining;
        existing.runningShares = 0;
        existing.costRemaining = 0;
      }
      existing.costSold += removed;
      existing.realised += t.shares * t.price - t.fees - removed;
    }

    map.set(ticker, existing);
  }

  const totals: Record<'SG' | 'US', RealisedPnl> = {
    SG: { realised: 0, costSold: 0 },
    US: { realised: 0, costSold: 0 },
  };
  for (const entry of map.values()) {
    totals[entry.market].realised += entry.realised;
    totals[entry.market].costSold += entry.costSold;
  }
  return totals;
}

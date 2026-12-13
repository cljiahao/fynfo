import {
  computeHoldings,
  investedBasis,
  realisedPnl,
} from '@/features/equity/lib/holdings';
import type { EquityTradeData } from '@/features/equity/types';
import { describe, expect, it } from 'vitest';

function trade(
  over: Partial<EquityTradeData> &
    Pick<EquityTradeData, 'ticker' | 'action' | 'shares' | 'price'>
): EquityTradeData {
  return { date: '2025-01-01', broker: 'test', fees: 0, ...over };
}

describe('realisedPnl (spec 217)', () => {
  it('is zero with no trades or only buys', () => {
    const zero = { realised: 0, costSold: 0 };
    expect(realisedPnl([])).toEqual({ SG: zero, US: zero });
    expect(
      realisedPnl([
        trade({ ticker: 'VOO', action: 'buy', shares: 1, price: 400 }),
      ])
    ).toEqual({ SG: zero, US: zero });
  });

  it('realises a partial sell against the average cost including buy fees', () => {
    const result = realisedPnl([
      trade({
        ticker: 'VOO',
        market: 'US',
        action: 'buy',
        shares: 10,
        price: 100,
        fees: 10,
        date: '2025-01-01',
      }),
      trade({
        ticker: 'VOO',
        market: 'US',
        action: 'buy',
        shares: 10,
        price: 120,
        fees: 10,
        date: '2025-02-01',
      }),
      trade({
        ticker: 'VOO',
        market: 'US',
        action: 'sell',
        shares: 5,
        price: 150,
        fees: 3,
        date: '2025-03-01',
      }),
    ]);
    // Average cost (1010 + 1210) / 20 = 111; 5 sold remove 555.
    expect(result.US.costSold).toBeCloseTo(555, 9);
    expect(result.US.realised).toBeCloseTo(750 - 3 - 555, 9);
    expect(result.SG).toEqual({ realised: 0, costSold: 0 });
  });

  it('realises a full sell, sell fees included, and keeps markets apart', () => {
    const result = realisedPnl([
      trade({
        ticker: 'D05',
        market: 'SG',
        action: 'buy',
        shares: 100,
        price: 30,
        fees: 25,
      }),
      trade({
        ticker: 'D05',
        market: 'SG',
        action: 'sell',
        shares: 100,
        price: 28,
        fees: 25,
        date: '2025-06-01',
      }),
      trade({
        ticker: 'AAPL',
        market: 'US',
        action: 'buy',
        shares: 2,
        price: 100,
      }),
      trade({
        ticker: 'AAPL',
        market: 'US',
        action: 'sell',
        shares: 1,
        price: 130,
        date: '2025-06-01',
      }),
    ]);
    expect(result.SG.realised).toBeCloseTo(2800 - 25 - 3025, 9);
    expect(result.SG.costSold).toBeCloseTo(3025, 9);
    expect(result.US.realised).toBeCloseTo(30, 9);
  });

  it('clears fractional residue into the cost sold, as computeHoldings does', () => {
    const trades = [
      trade({ ticker: 'VT', action: 'buy', shares: 0.1, price: 100 }),
      trade({ ticker: 'VT', action: 'buy', shares: 0.2, price: 100 }),
      trade({
        ticker: 'VT',
        action: 'sell',
        shares: 0.3,
        price: 110,
        date: '2025-02-01',
      }),
    ];
    expect(computeHoldings(trades)).toEqual([]);
    const result = realisedPnl(trades);
    expect(result.US.costSold).toBeCloseTo(30, 9);
    expect(result.US.realised).toBeCloseTo(3, 9);
  });

  it('orders a same-day buy before the sell it funds, whatever the input order', () => {
    const sell = trade({
      ticker: 'VOO',
      action: 'sell',
      shares: 5,
      price: 120,
      date: '2025-03-01',
    });
    const buy = trade({
      ticker: 'VOO',
      action: 'buy',
      shares: 10,
      price: 100,
      date: '2025-03-01',
    });
    expect(realisedPnl([sell, buy])).toEqual(realisedPnl([buy, sell]));
    expect(realisedPnl([sell, buy]).US.realised).toBeCloseTo(100, 9);
  });

  it('conserves cost: cost still held plus cost sold equals every buy', () => {
    // A seeded walk over valid trade lists (no sell larger than the position).
    let seed = 217;
    const random = () => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return seed / 2_147_483_648;
    };
    const tickers: Array<[string, 'SG' | 'US']> = [
      ['D05', 'SG'],
      ['ES3', 'SG'],
      ['VOO', 'US'],
      ['QQQ', 'US'],
    ];
    for (let run = 0; run < 200; run++) {
      const held = new Map<string, number>();
      const trades: EquityTradeData[] = [];
      for (let i = 0; i < 25; i++) {
        const [ticker, market] = tickers[Math.floor(random() * 4)];
        const position = held.get(ticker) ?? 0;
        const selling = position > 0 && random() < 0.4;
        const shares = selling
          ? random() < 0.3
            ? position
            : Math.round(position * random() * 1000) / 1000 || position
          : Math.round(random() * 100_000) / 1000 + 0.001;
        held.set(ticker, selling ? position - shares : position + shares);
        trades.push(
          trade({
            ticker,
            market,
            action: selling ? 'sell' : 'buy',
            shares,
            price: Math.round(random() * 50_000) / 100 + 0.01,
            fees: Math.round(random() * 2_000) / 100,
            date: `2025-${String(1 + Math.floor(i / 3)).padStart(2, '0')}-0${1 + (i % 3)}`,
          })
        );
      }
      const holdings = computeHoldings(trades);
      const realised = realisedPnl(trades);
      for (const market of ['SG', 'US'] as const) {
        const bought = trades
          .filter((t) => t.market === market && t.action === 'buy')
          .reduce((sum, t) => sum + t.shares * t.price + t.fees, 0);
        const stillHeld =
          investedBasis(holdings.filter((h) => h.market === market)) ?? NaN;
        expect(stillHeld + realised[market].costSold).toBeCloseTo(bought, 4);
      }
    }
  });
});

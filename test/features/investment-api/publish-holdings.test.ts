import { toPublishedHoldings } from '@/features/investment-api/lib/publish-holdings';
import { describe, expect, it } from 'vitest';

const sg = (ticker: string, shares = 100) => ({
  ticker,
  market: 'SG' as const,
  shares,
});

describe('toPublishedHoldings', () => {
  it.each([
    ['OCBC', 'O39'],
    ['UOB', 'U11'],
    ['ASCENDAS', 'A17U'],
    ['FCT', 'J69U'],
    ['FLCT', 'BUOU'],
    ['KDC', 'AJBU'],
    ['LENDLEASE', 'JYEU'],
    ['MIT', 'ME8U'],
    ['MLT', 'M44U'],
    ['NETLINK', 'CJLU'],
    ['SASSEUR', 'CRPU'],
    ['SUNTEC', 'T82U'],
  ])('maps SG %s to %s', (name, code) => {
    expect(toPublishedHoldings([sg(name)])).toEqual([sg(code)]);
  });

  it('keeps an SGX code unchanged', () => {
    expect(toPublishedHoldings([sg('O39')])).toEqual([sg('O39')]);
  });

  it('upper-cases an unknown SG ticker', () => {
    expect(toPublishedHoldings([sg('es3')])).toEqual([sg('ES3')]);
  });

  it('leaves US tickers untouched', () => {
    const us = { ticker: 'AAPL', market: 'US' as const, shares: 3 };
    expect(toPublishedHoldings([us])).toEqual([us]);
  });

  it('sums shares when a name and its code collapse together', () => {
    expect(toPublishedHoldings([sg('OCBC', 100), sg('O39', 50)])).toEqual([
      sg('O39', 150),
    ]);
  });

  it('does not merge across markets', () => {
    const us = { ticker: 'O39', market: 'US' as const, shares: 1 };
    expect(toPublishedHoldings([sg('O39'), us])).toHaveLength(2);
  });
});

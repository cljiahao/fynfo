export { getDividends } from './actions/dividend-actions';
export { getTrades } from './actions/equity-actions';
export * from './components';
export * from './hooks';
export type { DividendData, EquityTradeData } from './types';

export { runDividendAutoScan, shouldAutoScan } from './lib/auto-scan';
export {
  averageMonthlyTTM,
  expenseCoverage,
  forwardEstimate,
  topTickerShares,
  trailingTwelveMonthChange,
} from './lib/dividend-breakdown';
export { dividendSummary, toSGD } from './lib/dividend-metrics';
export {
  computeHoldings,
  holdingMarkets,
  investedBasis,
  realisedPnl,
} from './lib/holdings';
export type { Holding, RealisedPnl } from './lib/holdings';
export { buildCashFlows, verifiedIRR } from './lib/mwr';
export { deriveSgxCode, getMarket, resolveMarket } from './lib/ticker-map';
export {
  finiteProduct,
  holdingPrice,
  marketValue,
  nativeCurrency,
  validExchangeRate,
} from './lib/valuation';
export type { ValuationQuote } from './lib/valuation';

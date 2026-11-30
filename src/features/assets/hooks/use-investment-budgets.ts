'use client';

import {
  computeHoldings,
  finiteProduct,
  holdingMarkets,
  resolveMarket,
  useExchangeRate,
  useStockPrices,
  useTrades,
  validExchangeRate,
} from '@/features/equity';
import { loadLocal } from '@/lib/utils/local-store';
import { useMemo } from 'react';
import {
  computeInvestmentBreakdown,
  computeMarketEquity,
  computeQuarterSpend,
  getCurrentQuarter,
  sumCat,
  type CashAlloc,
  type Ratios,
} from '../lib/investment-math';
import type { SnapshotData } from '../types';

export const CASH_ALLOC_KEY = 'fynfo-cash-allocation';
export const RATIOS_KEY = 'fynfo-investment-ratios';

export const DEFAULT_RATIOS: Ratios = { rsp: 30, us: 20, sg: 50 };
export const DEFAULT_CASH_ALLOC: CashAlloc = { sg: 60, us: 40 };

export function loadRatios(): Ratios {
  return loadLocal(RATIOS_KEY, DEFAULT_RATIOS);
}

export function loadCashAlloc(): CashAlloc {
  return loadLocal(CASH_ALLOC_KEY, DEFAULT_CASH_ALLOC);
}

export interface InvestmentBudgetsParams {
  investmentAmount: number;
  emergencyFundGoal: number;
  warChestGoal: number;
  householdEarmark: number;
  snapshot?: Pick<SnapshotData, 'entries'>;
  ratios: Ratios;
  cashAlloc: CashAlloc;
}

/**
 * The investment breakdown with its live inputs (trades, quotes, exchange rate).
 * The breakdown card and the published investable amount both read this, so the
 * two cannot drift apart.
 */
export function useInvestmentBudgets(params: InvestmentBudgetsParams) {
  const {
    investmentAmount,
    emergencyFundGoal,
    warChestGoal,
    householdEarmark,
    snapshot,
    ratios,
    cashAlloc,
  } = params;
  const { data: trades, isError: tradesError } = useTrades();

  // useMemo justified: iterates all trades to aggregate holdings by market
  const holdings = useMemo(() => computeHoldings(trades ?? []), [trades]);

  const heldTickers = holdings.map((h) => h.ticker);
  const { data: prices, isError: pricesError } = useStockPrices(
    heldTickers,
    holdingMarkets(holdings)
  );
  const { data: exchangeRate, isError: rateError } = useExchangeRate(
    'USD',
    'SGD'
  );
  const rate =
    !rateError && validExchangeRate(exchangeRate) ? exchangeRate : null;

  const { sgEquity, usEquity } = computeMarketEquity(
    holdings,
    pricesError ? undefined : prices,
    rate
  );

  const {
    label: qLabel,
    start: qStart,
    end: qEnd,
    daysLeft: qDaysLeft,
  } = getCurrentQuarter();

  // useMemo justified: filters and sums trades for current quarter per market
  const { sgSpent, usSpent } = useMemo(
    () => computeQuarterSpend(trades ?? [], qStart, qEnd, resolveMarket),
    [trades, qStart, qEnd]
  );

  const currentSavings = snapshot ? sumCat(snapshot.entries, 'savings') : 0;
  const currentBonds = snapshot ? sumCat(snapshot.entries, 'bonds') : 0;
  const usSpentSgd =
    usSpent === 0 ? 0 : rate === null ? 0 : (finiteProduct(usSpent, rate) ?? 0);

  const breakdown = useMemo(
    () =>
      computeInvestmentBreakdown({
        investmentAmount,
        ratios,
        cashAlloc,
        savings: currentSavings,
        bonds: currentBonds,
        emergencyFundGoal,
        warChestGoal,
        householdEarmark,
        sgEquity: sgEquity ?? 0,
        usEquity: usEquity ?? 0,
        sgSpent,
        usSpent: usSpentSgd,
      }),
    [
      investmentAmount,
      ratios,
      cashAlloc,
      currentSavings,
      currentBonds,
      emergencyFundGoal,
      warChestGoal,
      householdEarmark,
      sgEquity,
      usEquity,
      sgSpent,
      usSpentSgd,
    ]
  );

  const estimatesReady =
    !tradesError &&
    trades !== undefined &&
    sgEquity !== null &&
    usEquity !== null &&
    (usSpent === 0 ||
      (rate !== null && finiteProduct(usSpent, rate) !== null)) &&
    Object.values(breakdown.budgets).every((market) =>
      Object.values(market).every(Number.isFinite)
    );

  return {
    breakdown,
    estimatesReady,
    holdings,
    sgEquity,
    usEquity,
    sgSpent,
    usSpent,
    usSpentSgd,
    currentSavings,
    currentBonds,
    quarter: { label: qLabel, daysLeft: qDaysLeft },
  };
}

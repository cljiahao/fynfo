'use client';

import {
  derivePersonalSurplus,
  plannerExpensesOverride,
  resolvePlannerExpenses,
  useExpensesChoiceAtMount,
  useInvestableBudgets,
  usePlannerSettings,
  useSnapshots,
} from '@/features/assets';
import {
  computeHoldings,
  holdingMarkets,
  useDividends,
  useExchangeRate,
  useStockPrices,
  useTrades,
  validExchangeRate,
} from '@/features/equity';
import { useExpenses } from '@/features/expenses';
import { useHouseholdPlan } from '@/features/household';
import { useProfile } from '@/features/profile';
import {
  useSalaryRecords,
  useSalaryYtdStats,
  useTaxReliefs,
  type SalaryData,
} from '@/features/salary';
import type { ViewName } from '@/lib/api-v1/views';
import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { MAX_HOLDINGS } from '../lib/holdings-limit';
import { toInvestable } from '../lib/investable';
import { toPublishedHoldings } from '../lib/publish-holdings';
import { buildCashflowView, singaporeToday } from '../lib/view-cashflow';
import { buildPlanningView } from '../lib/view-planning';
import { buildByClass, buildPortfolioView } from '../lib/view-portfolio';
import { buildTaxView } from '../lib/view-tax';
import { usePublishSummary } from './use-publish-summary';
import { usePublishViews } from './use-publish-views';

const DAY_CHECK_MS = 10 * 60 * 1000;
const NO_SALARY: SalaryData[] = [];

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Rolls over at midnight (UTC unless `read` uses another calendar) so a tab left open
 * republishes before callers' 8-day limit.
 */
function useToday(read: () => string = today): string {
  const [day, setDay] = useState(read);
  useEffect(() => {
    const id = setInterval(() => setDay(read()), DAY_CHECK_MS);
    return () => clearInterval(id);
  }, [read]);
  return day;
}

function sgToday(): string {
  return singaporeToday();
}

/**
 * Publishes the sealed summary when the dashboard mounts unlocked, and again when the day, the
 * user, the investable figures or the holdings change. The dashboard only mounts this while the vault is
 * unlocked, so locking and unlocking again remounts it and publishes afresh; no flag survives
 * a lock. Surplus is null until snapshots, settings and expenses have all loaded, so partial
 * data is never sent. Holdings ride along with the same publish and are left out when the
 * trades read failed; the publish waits for that read to settle. A publish that sealed for nobody is not remembered, so it is retried.
 */
export function usePublishSummaryOnUnlock(userId: string): void {
  const snapshots = useSnapshots();
  const settings = usePlannerSettings();
  const expenses = useExpenses();
  const budgets = useInvestableBudgets();
  const trades = useTrades();
  const choice = useExpensesChoiceAtMount();
  const [now] = useState(() => new Date());
  const day = useToday();
  const { mutate } = usePublishSummary();
  const published = useRef<string | null>(null);
  const inFlight = useRef<string | null>(null);
  const household = useHouseholdPlan();
  const profile = useProfile();
  const salary = useSalaryRecords();
  const sgDay = useToday(sgToday);
  const dividends = useDividends();
  const { mutate: mutateViews } = usePublishViews();
  const viewsPublished = useRef<Partial<Record<ViewName, string>>>({});
  const viewsInFlight = useRef<Partial<Record<ViewName, string>>>({});

  const resolved = resolvePlannerExpenses(choice, expenses.data, now);
  const override = plannerExpensesOverride(resolved);
  const averageExpense = expenses.data ? resolved.avg12 : null;

  // Memoised so the summary effect does not re-run on every render of the dashboard.
  const surplus = useMemo(
    () =>
      snapshots.data && settings.isSuccess && averageExpense !== null
        ? derivePersonalSurplus({
            snapshots: snapshots.data,
            settings: settings.data,
            averageExpense,
            override,
          })
        : null,
    [
      snapshots.data,
      settings.isSuccess,
      settings.data,
      averageExpense,
      override,
    ]
  );
  // Holdings are omitted when trades failed, so a failed read never looks like "no positions".
  // Above the cap the list would not fit the stored summary, so it is left out rather than
  // failing the surplus publish.
  const net = useMemo(
    () => (trades.isSuccess ? computeHoldings(trades.data) : null),
    [trades.isSuccess, trades.data]
  );
  const holdings = useMemo(() => {
    if (net === null || net.length > MAX_HOLDINGS) return undefined;
    return toPublishedHoldings(net);
  }, [net]);
  // Quotes and the rate for the portfolio view; the same queries the equity page uses.
  const tickers = useMemo(() => (net ?? []).map((h) => h.ticker), [net]);
  const markets = useMemo(() => holdingMarkets(net ?? []), [net]);
  const prices = useStockPrices(tickers, markets);
  const fx = useExchangeRate('USD', 'SGD');
  const tradesSettled = trades.isSuccess || trades.isError;
  // Left out until the planner inputs load, so callers never see invented zeros.
  const investable = useMemo(
    () => toInvestable(budgets) ?? undefined,
    [budgets]
  );
  const holdingsKey = holdings === undefined ? '-' : JSON.stringify(holdings);
  const investableKey =
    investable === undefined ? '-' : JSON.stringify(investable);

  // Reads the latest figures at publish time; the keys below are what trigger a republish.
  const publish = useEffectEvent((key: string, figures: typeof surplus) => {
    if (figures === null) return;
    inFlight.current = key;
    mutate(
      { surplus: figures, investable, holdings },
      {
        onSuccess: (result) => {
          if (result.published > 0) published.current = key;
        },
        onSettled: () => {
          inFlight.current = null;
        },
      }
    );
  });

  // The planning view waits until every input has settled, so a key left out means
  // its read failed or it is unset, never that it was still loading.
  const planningSettled =
    (snapshots.isSuccess || snapshots.isError) &&
    (settings.isSuccess || settings.isError) &&
    (expenses.isSuccess || expenses.isError) &&
    (household.isSuccess || household.isError) &&
    (profile.isSuccess || profile.isError);
  const planning = useMemo(
    () =>
      planningSettled
        ? buildPlanningView({
            now: new Date(`${day}T00:00:00Z`),
            snapshots: snapshots.data,
            reserves:
              snapshots.data && settings.isSuccess && averageExpense !== null
                ? {
                    snapshots: snapshots.data,
                    settings: settings.data,
                    averageExpense,
                    override,
                  }
                : undefined,
            household: household.isSuccess ? household.data : undefined,
            birthYear: profile.isSuccess
              ? (profile.data?.birthYear ?? null)
              : undefined,
          })
        : null,
    [
      planningSettled,
      day,
      snapshots.data,
      settings.isSuccess,
      settings.data,
      averageExpense,
      override,
      household.isSuccess,
      household.data,
      profile.isSuccess,
      profile.data,
    ]
  );
  const planningKey = planning === null ? null : JSON.stringify(planning);

  // The cashflow view follows the same rule over its own inputs, and the Singapore calendar.
  const cashflowSettled =
    (salary.isSuccess || salary.isError) &&
    (expenses.isSuccess || expenses.isError) &&
    (household.isSuccess || household.isError);
  const cashflow = useMemo(
    () =>
      cashflowSettled
        ? buildCashflowView({
            now: new Date(`${sgDay}T12:00:00+08:00`),
            salary: salary.isSuccess ? salary.data : undefined,
            expenses: expenses.isSuccess ? expenses.data : undefined,
            household: household.isSuccess ? household.data : undefined,
          })
        : null,
    [
      cashflowSettled,
      sgDay,
      salary.isSuccess,
      salary.data,
      expenses.isSuccess,
      expenses.data,
      household.isSuccess,
      household.data,
    ]
  );
  const cashflowKey = cashflow === null ? null : JSON.stringify(cashflow);

  // The portfolio view waits for trades, dividends, quotes and the rate to settle; a failed
  // quote or rate read leaves those keys out rather than holding the view back.
  const pricesSettled =
    tickers.length === 0 || prices.isSuccess || prices.isError;
  const fxSettled = fx.isSuccess || fx.isError;

  // Investable figures derive from salary, settings, expenses, snapshots and the household plan,
  // and equity needs quotes and the rate, so waiting for them (and trades) sends one summary
  // instead of one per input that lands.
  const summarySettled =
    tradesSettled &&
    planningSettled &&
    cashflowSettled &&
    pricesSettled &&
    fxSettled;

  const portfolioSettled =
    (trades.isSuccess || trades.isError) &&
    (dividends.isSuccess || dividends.isError) &&
    pricesSettled &&
    fxSettled &&
    (snapshots.isSuccess || snapshots.isError) &&
    (expenses.isSuccess || expenses.isError);
  const rate = useMemo(
    () =>
      fx.isSuccess && validExchangeRate(fx.data)
        ? {
            usdSgd: fx.data,
            fetchedAt: new Date(fx.dataUpdatedAt).toISOString(),
          }
        : undefined,
    [fx.isSuccess, fx.data, fx.dataUpdatedAt]
  );
  const viewNow = useMemo(
    () =>
      now.toISOString().slice(0, 10) === day
        ? now
        : new Date(`${day}T00:00:00Z`),
    [now, day]
  );
  const portfolio = useMemo(
    () =>
      portfolioSettled
        ? buildPortfolioView({
            now: viewNow,
            trades: trades.isSuccess ? trades.data : undefined,
            prices: prices.isSuccess ? prices.data : undefined,
            fx: rate,
            dividends: dividends.isSuccess ? dividends.data : undefined,
            snapshots: snapshots.isSuccess ? snapshots.data : undefined,
            averageExpense: averageExpense ?? undefined,
            override,
          })
        : null,
    [
      portfolioSettled,
      viewNow,
      trades.isSuccess,
      trades.data,
      prices.isSuccess,
      prices.data,
      rate,
      dividends.isSuccess,
      dividends.data,
      snapshots.isSuccess,
      snapshots.data,
      averageExpense,
      override,
    ]
  );
  // Quotes poll every five minutes, so they stay out of the key: the view republishes when
  // the day rolls over, trades or dividends change, or a quote or the rate appears or fails.
  const pricedTickers = prices.isSuccess
    ? Object.keys(prices.data ?? {})
        .sort()
        .join(',')
    : '-';
  const portfolioKey =
    portfolio === null
      ? null
      : JSON.stringify([
          day,
          trades.data,
          dividends.isSuccess ? dividends.data : null,
          pricedTickers,
          rate !== undefined,
          snapshots.isSuccess ? buildByClass(snapshots.data) : null,
          averageExpense,
          override,
        ]);

  // The tax view reads the salary page's own estimate, with the profile passed in as the page
  // does, so the two cannot disagree. It waits for the salary records here and for the profile
  // and reliefs inside the builder. The key is the view itself, and `days_left` is in it, so the
  // view republishes every Singapore day through December.
  const salaryStats = useSalaryYtdStats(
    salary.isSuccess ? salary.data : NO_SALARY,
    profile
  );
  const savedReliefs = useTaxReliefs(salaryStats.currentYear);
  const tax =
    salary.isSuccess || salary.isError
      ? buildTaxView({
          today: sgDay,
          stats: salaryStats,
          salaryLoaded: salary.isSuccess,
          reliefs: savedReliefs.isSuccess ? savedReliefs.data : undefined,
        })
      : null;
  const taxKey = tax === null ? null : JSON.stringify(tax);

  // Each view is published on its own, so one view's inputs never hold back the other.
  const publishView = useEffectEvent((view: ViewName, key: string) => {
    const input =
      view === 'planning'
        ? planning && { planning }
        : view === 'cashflow'
          ? cashflow && { cashflow }
          : view === 'portfolio'
            ? portfolio && { portfolio }
            : tax && { tax };
    if (!input) return;
    viewsInFlight.current[view] = key;
    mutateViews(input, {
      onSuccess: (result) => {
        if (result.published > 0) viewsPublished.current[view] = key;
      },
      onSettled: () => {
        viewsInFlight.current[view] = undefined;
      },
    });
  });

  useEffect(() => {
    if (planningKey === null) return;
    const key = `${userId}:${planningKey}`;
    if (
      viewsPublished.current.planning === key ||
      viewsInFlight.current.planning === key
    )
      return;
    publishView('planning', key);
  }, [userId, planningKey]);

  useEffect(() => {
    if (cashflowKey === null) return;
    const key = `${userId}:${cashflowKey}`;
    if (
      viewsPublished.current.cashflow === key ||
      viewsInFlight.current.cashflow === key
    )
      return;
    publishView('cashflow', key);
  }, [userId, cashflowKey]);

  useEffect(() => {
    if (portfolioKey === null) return;
    const key = `${userId}:${portfolioKey}`;
    if (
      viewsPublished.current.portfolio === key ||
      viewsInFlight.current.portfolio === key
    )
      return;
    publishView('portfolio', key);
  }, [userId, portfolioKey]);

  useEffect(() => {
    if (taxKey === null) return;
    const key = `${userId}:${taxKey}`;
    if (viewsPublished.current.tax === key || viewsInFlight.current.tax === key)
      return;
    publishView('tax', key);
  }, [userId, taxKey]);

  useEffect(() => {
    if (surplus === null || !summarySettled) return;
    const key = `${userId}:${day}:${investableKey}:${holdingsKey}`;
    if (published.current === key || inFlight.current === key) return;
    publish(key, surplus);
  }, [userId, day, surplus, investableKey, holdingsKey, summarySettled]);
}

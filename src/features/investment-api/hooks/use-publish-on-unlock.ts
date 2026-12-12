'use client';

import {
  calcRecentAvgExpense,
  derivePersonalSurplus,
  useExpensesOverride,
  useInvestableBudgets,
  usePlannerSettings,
  useSnapshots,
} from '@/features/assets';
import { computeHoldings, useTrades } from '@/features/equity';
import { useExpenses } from '@/features/expenses';
import { useHouseholdPlan } from '@/features/household';
import { useProfile } from '@/features/profile';
import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { MAX_HOLDINGS } from '../lib/holdings-limit';
import { toInvestable } from '../lib/investable';
import { toPublishedHoldings } from '../lib/publish-holdings';
import { buildPlanningView } from '../lib/view-planning';
import { usePublishSummary } from './use-publish-summary';
import { usePublishViews } from './use-publish-views';

const DAY_CHECK_MS = 10 * 60 * 1000;

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Rolls over at midnight UTC so a tab left open republishes before callers' 8-day limit. */
function useToday(): string {
  const [day, setDay] = useState(today);
  useEffect(() => {
    const id = setInterval(() => setDay(today()), DAY_CHECK_MS);
    return () => clearInterval(id);
  }, []);
  return day;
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
  const { override } = useExpensesOverride();
  const [now] = useState(() => new Date());
  const day = useToday();
  const { mutate } = usePublishSummary();
  const published = useRef<string | null>(null);
  const inFlight = useRef<string | null>(null);
  const household = useHouseholdPlan();
  const profile = useProfile();
  const { mutate: mutateViews } = usePublishViews();
  const viewsPublished = useRef<string | null>(null);
  const viewsInFlight = useRef<string | null>(null);

  const surplus =
    snapshots.data && settings.isSuccess && expenses.data
      ? derivePersonalSurplus({
          snapshots: snapshots.data,
          settings: settings.data,
          averageExpense: calcRecentAvgExpense(expenses.data, now, 12).average,
          override,
        })
      : null;
  // Holdings are omitted when trades failed, so a failed read never looks like "no positions".
  // Above the cap the list would not fit the stored summary, so it is left out rather than
  // failing the surplus publish.
  const holdings = useMemo(() => {
    if (!trades.isSuccess) return undefined;
    const net = computeHoldings(trades.data);
    if (net.length > MAX_HOLDINGS) return undefined;
    return toPublishedHoldings(net);
  }, [trades.isSuccess, trades.data]);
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
  const averageExpense = expenses.data
    ? calcRecentAvgExpense(expenses.data, now, 12).average
    : null;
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

  const publishViews = useEffectEvent((key: string) => {
    if (planning === null) return;
    viewsInFlight.current = key;
    mutateViews(
      { planning },
      {
        onSuccess: (result) => {
          if (result.published > 0) viewsPublished.current = key;
        },
        onSettled: () => {
          viewsInFlight.current = null;
        },
      }
    );
  });

  useEffect(() => {
    if (planningKey === null) return;
    const key = `${userId}:${planningKey}`;
    if (viewsPublished.current === key || viewsInFlight.current === key) return;
    publishViews(key);
  }, [userId, planningKey]);

  useEffect(() => {
    if (surplus === null || !tradesSettled) return;
    const key = `${userId}:${day}:${investableKey}:${holdingsKey}`;
    if (published.current === key || inFlight.current === key) return;
    publish(key, surplus);
  }, [userId, day, surplus, investableKey, holdingsKey, tradesSettled]);
}

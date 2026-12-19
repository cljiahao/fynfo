'use client';

import { Card, CardContent } from '@/components/ui/card';
import {
  DEFAULT_PLANNER_SETTINGS,
  FreedomAssumptionsForm,
  PlannerSettingsSheet,
  useFreedomAssumptions,
  usePlannerSettings,
  useUpsertPlannerSettings,
  type PlannerSettingsData,
  type PlannerSettingsValues,
} from '@/features/assets';
import { useAmountVisibility } from '@/features/privacy';
import { useCallback, useEffect, useRef, useState } from 'react';

const SAVE_DELAY_MS = 800;

type FreedomAssumptions = ReturnType<
  typeof useFreedomAssumptions
>['assumptions'];

function valuesFrom(data: PlannerSettingsData): PlannerSettingsValues {
  const defaults = DEFAULT_PLANNER_SETTINGS;
  return {
    emergencyMonths: data.emergencyMonths,
    warChestMonths: data.warChestMonths,
    titheEnabled: data.titheEnabled,
    tithePctInput: data.tithePct,
    allowanceEnabled: data.allowanceEnabled,
    allowancePctInput: data.allowancePct,
    expenseBufferPct: data.expenseBufferPct ?? 0,
    insurancePct: data.insurancePct ?? defaults.insurancePct ?? 0,
    dividendSpendThresholdPct:
      data.dividendSpendThresholdPct ?? defaults.dividendSpendThresholdPct ?? 0,
    dividendSpendSharePct:
      data.dividendSpendSharePct ?? defaults.dividendSpendSharePct ?? 0,
  };
}

function toPlannerData(
  saved: PlannerSettingsData,
  next: PlannerSettingsValues
): PlannerSettingsData {
  return {
    ...saved,
    emergencyMonths: next.emergencyMonths,
    warChestMonths: next.warChestMonths,
    titheEnabled: next.titheEnabled,
    tithePct: next.tithePctInput,
    allowanceEnabled: next.allowanceEnabled,
    allowancePct: next.allowancePctInput,
    expenseBufferPct: next.expenseBufferPct,
    insurancePct: next.insurancePct,
    dividendSpendThresholdPct: next.dividendSpendThresholdPct,
    dividendSpendSharePct: next.dividendSpendSharePct,
  };
}

interface Pending {
  values: PlannerSettingsValues;
  hideEpoch: number;
}

/**
 * Both editors write the same planner_settings row, so every save is built
 * from one latest-saved ref plus whatever planner edit is pending. A freedom
 * save sends both in a single upsert so neither can overwrite the other.
 */
function usePlannerAutosave(saved: PlannerSettingsData) {
  const { canReveal, getHideEpoch } = useAmountVisibility();
  const { mutate, mutateAsync } = useUpsertPlannerSettings();
  const savedRef = useRef(saved);
  const pendingRef = useRef<Pending | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    savedRef.current = saved;
  }, [saved]);

  const take = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const pending = pendingRef.current;
    pendingRef.current = null;
    return pending;
  }, []);

  const send = useCallback(
    (pending: Pending | null) => {
      if (!pending || !canReveal() || getHideEpoch() !== pending.hideEpoch)
        return;
      const data = toPlannerData(savedRef.current, pending.values);
      savedRef.current = data;
      mutate(data);
    },
    [canReveal, getHideEpoch, mutate]
  );

  const schedule = useCallback(
    (next: PlannerSettingsValues) => {
      if (!canReveal()) return;
      take();
      pendingRef.current = { values: next, hideEpoch: getHideEpoch() };
      timer.current = setTimeout(() => send(take()), SAVE_DELAY_MS);
    },
    [canReveal, getHideEpoch, send, take]
  );

  const saveFreedom = useCallback(
    async (next: FreedomAssumptions) => {
      const pending = take();
      const base =
        pending && getHideEpoch() === pending.hideEpoch
          ? toPlannerData(savedRef.current, pending.values)
          : savedRef.current;
      const data: PlannerSettingsData = {
        ...base,
        freedomRealReturnPct: next.realReturnPct,
        freedomWithdrawalRatePct: next.withdrawalRatePct,
        freedomTargetYear: next.targetYear,
      };
      savedRef.current = data;
      await mutateAsync(data);
    },
    [getHideEpoch, mutateAsync, take]
  );

  const sendRef = useRef(send);
  const takeRef = useRef(take);
  useEffect(() => {
    sendRef.current = send;
    takeRef.current = take;
  }, [send, take]);
  useEffect(() => () => sendRef.current(takeRef.current()), []);

  return { schedule, saveFreedom };
}

function PlannerSettingsEditor({
  saved,
  schedule,
}: {
  saved: PlannerSettingsData;
  schedule: (next: PlannerSettingsValues) => void;
}) {
  const [values, setValues] = useState(() => valuesFrom(saved));
  const valuesRef = useRef(values);

  const onChange = (patch: Partial<PlannerSettingsValues>) => {
    const next = { ...valuesRef.current, ...patch };
    valuesRef.current = next;
    setValues(next);
    schedule(next);
  };

  return (
    <div className="space-y-2">
      <h3 className="text-sm font-medium">Savings targets and giving</h3>
      <p className="text-muted-foreground text-sm">
        Emergency fund, war chest, tithe, allowance and insurance. These shape
        your allocation estimate.
      </p>
      <PlannerSettingsSheet values={values} onChange={onChange} />
    </div>
  );
}

function FreedomAssumptionsEditor({
  saveFreedom,
}: {
  saveFreedom: (next: FreedomAssumptions) => Promise<void>;
}) {
  const { assumptions } = useFreedomAssumptions();
  const [isSaving, setIsSaving] = useState(false);
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-medium">Freedom projection</h3>
      <FreedomAssumptionsForm
        assumptions={assumptions}
        currentYear={new Date().getFullYear()}
        onSave={async (next) => {
          setIsSaving(true);
          try {
            await saveFreedom(next);
          } finally {
            setIsSaving(false);
          }
        }}
        isSaving={isSaving}
      />
    </div>
  );
}

function PlannerEditors({ saved }: { saved: PlannerSettingsData }) {
  const { schedule, saveFreedom } = usePlannerAutosave(saved);
  return (
    <>
      <PlannerSettingsEditor saved={saved} schedule={schedule} />
      <FreedomAssumptionsEditor saveFreedom={saveFreedom} />
    </>
  );
}

export function PlannerSection() {
  const settings = usePlannerSettings();

  return (
    <Card>
      <CardContent className="space-y-6 pt-6">
        {settings.isError && !settings.data ? (
          <p role="alert" className="text-destructive text-sm">
            Could not load your planner settings. Reload to try again.
          </p>
        ) : settings.isPending ? (
          <p className="text-muted-foreground text-sm">Loading settings...</p>
        ) : (
          <PlannerEditors saved={settings.data ?? DEFAULT_PLANNER_SETTINGS} />
        )}
      </CardContent>
    </Card>
  );
}

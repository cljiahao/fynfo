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

/**
 * Both editors write the same planner_settings row, so they share one pending
 * edit and read the latest saved row when it fires rather than when it was
 * scheduled.
 */
function usePlannerAutosave(saved: PlannerSettingsData) {
  const { canReveal, getHideEpoch } = useAmountVisibility();
  const { mutate } = useUpsertPlannerSettings();
  const savedRef = useRef(saved);
  const pendingRef = useRef<PlannerSettingsValues | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    savedRef.current = saved;
  }, [saved]);

  const cancel = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    pendingRef.current = null;
  }, []);

  const flush = useCallback(() => {
    const pending = pendingRef.current;
    cancel();
    if (pending && canReveal())
      mutate(toPlannerData(savedRef.current, pending));
  }, [cancel, canReveal, mutate]);

  const schedule = useCallback(
    (next: PlannerSettingsValues) => {
      if (!canReveal()) return;
      const hideEpoch = getHideEpoch();
      if (timer.current) clearTimeout(timer.current);
      pendingRef.current = next;
      timer.current = setTimeout(() => {
        const pending = pendingRef.current;
        cancel();
        if (pending && canReveal() && getHideEpoch() === hideEpoch)
          mutate(toPlannerData(savedRef.current, pending));
      }, SAVE_DELAY_MS);
    },
    [cancel, canReveal, getHideEpoch, mutate]
  );

  const flushRef = useRef(flush);
  useEffect(() => {
    flushRef.current = flush;
  }, [flush]);
  useEffect(() => () => flushRef.current(), []);

  return { schedule, flush };
}

function PlannerSettingsEditor({
  saved,
  schedule,
}: {
  saved: PlannerSettingsData;
  schedule: (next: PlannerSettingsValues) => void;
}) {
  const [values, setValues] = useState(() => valuesFrom(saved));
  const isFirstRender = useRef(true);

  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    schedule(values);
  }, [values, schedule]);

  return (
    <div className="space-y-2">
      <h3 className="text-sm font-medium">Savings targets and giving</h3>
      <p className="text-muted-foreground text-sm">
        Emergency fund, war chest, tithe, allowance and insurance. These shape
        your allocation estimate.
      </p>
      <PlannerSettingsSheet
        values={values}
        onChange={(patch) => setValues((current) => ({ ...current, ...patch }))}
      />
    </div>
  );
}

function FreedomAssumptionsEditor({ flush }: { flush: () => void }) {
  const { assumptions, save, isSaving } = useFreedomAssumptions();
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-medium">Freedom projection</h3>
      <FreedomAssumptionsForm
        assumptions={assumptions}
        currentYear={new Date().getFullYear()}
        onSave={async (next) => {
          flush();
          await save(next);
        }}
        isSaving={isSaving}
      />
    </div>
  );
}

function PlannerEditors({ saved }: { saved: PlannerSettingsData }) {
  const { schedule, flush } = usePlannerAutosave(saved);
  return (
    <>
      <PlannerSettingsEditor saved={saved} schedule={schedule} />
      <FreedomAssumptionsEditor flush={flush} />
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
          <p className="text-muted-foreground text-sm">Loading settings…</p>
        ) : (
          <PlannerEditors saved={settings.data ?? DEFAULT_PLANNER_SETTINGS} />
        )}
      </CardContent>
    </Card>
  );
}

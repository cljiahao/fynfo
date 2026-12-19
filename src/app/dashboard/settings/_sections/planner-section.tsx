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

function PlannerSettingsEditor({ saved }: { saved: PlannerSettingsData }) {
  const { canReveal } = useAmountVisibility();
  const { mutate } = useUpsertPlannerSettings();
  const [values, setValues] = useState(() => valuesFrom(saved));
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    []
  );

  const onChange = useCallback(
    (patch: Partial<PlannerSettingsValues>) => {
      setValues((current) => {
        const next = { ...current, ...patch };
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => {
          if (!canReveal()) return;
          mutate({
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
          });
        }, SAVE_DELAY_MS);
        return next;
      });
    },
    [canReveal, mutate, saved]
  );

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

function FreedomAssumptionsEditor() {
  const { assumptions, save, isSaving } = useFreedomAssumptions();
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-medium">Freedom projection</h3>
      <FreedomAssumptionsForm
        assumptions={assumptions}
        currentYear={new Date().getFullYear()}
        onSave={save}
        isSaving={isSaving}
      />
    </div>
  );
}

export function PlannerSection() {
  const settings = usePlannerSettings();

  return (
    <Card>
      <CardContent className="space-y-6 pt-6">
        {settings.isError ? (
          <p role="alert" className="text-destructive text-sm">
            Could not load your planner settings. Reload to try again.
          </p>
        ) : settings.isPending ? (
          <p className="text-muted-foreground text-sm">Loading settings…</p>
        ) : (
          <>
            <PlannerSettingsEditor
              saved={settings.data ?? DEFAULT_PLANNER_SETTINGS}
            />
            <FreedomAssumptionsEditor />
          </>
        )}
      </CardContent>
    </Card>
  );
}

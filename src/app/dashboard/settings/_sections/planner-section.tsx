'use client';

import { Button } from '@/components/ui/button';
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
import { useRef, useState } from 'react';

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

const sameValues = (a: PlannerSettingsValues, b: PlannerSettingsValues) =>
  JSON.stringify(a) === JSON.stringify(b);

function PlannerEditors({ server }: { server: PlannerSettingsData }) {
  const { canReveal, getHideEpoch } = useAmountVisibility();
  const { mutateAsync, isPending } = useUpsertPlannerSettings();
  const { assumptions } = useFreedomAssumptions();
  const [values, setValues] = useState(() => valuesFrom(server));
  const [base, setBase] = useState(values);
  const [syncedFrom, setSyncedFrom] = useState(server);
  const [status, setStatus] = useState<'idle' | 'saved' | 'error'>('idle');
  const [freedomError, setFreedomError] = useState(false);
  const editEpoch = useRef(getHideEpoch());
  const dirty = !sameValues(values, base);

  if (server !== syncedFrom && !dirty) {
    const fresh = valuesFrom(server);
    setSyncedFrom(server);
    setValues(fresh);
    setBase(fresh);
  }

  const onChange = (patch: Partial<PlannerSettingsValues>) => {
    editEpoch.current = getHideEpoch();
    setStatus('idle');
    setValues((current) => ({ ...current, ...patch }));
  };

  const save = async () => {
    if (!canReveal() || getHideEpoch() !== editEpoch.current) return;
    try {
      await mutateAsync(toPlannerData(server, values));
      setBase(values);
      setStatus('saved');
    } catch {
      setStatus('error');
    }
  };

  const saveFreedom = async (next: FreedomAssumptions) => {
    setFreedomError(false);
    try {
      await mutateAsync({
        ...server,
        freedomRealReturnPct: next.realReturnPct,
        freedomWithdrawalRatePct: next.withdrawalRatePct,
        freedomTargetYear: next.targetYear,
      });
    } catch {
      setFreedomError(true);
    }
  };

  return (
    <>
      <div className="space-y-2">
        <h3 className="text-sm font-medium">Savings targets and giving</h3>
        <p className="text-muted-foreground text-sm">
          Emergency fund, war chest, tithe, allowance and insurance. These shape
          your allocation estimate.
        </p>
        <PlannerSettingsSheet values={values} onChange={onChange} />
        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            size="sm"
            onClick={() => void save()}
            disabled={!dirty || isPending || !canReveal()}
          >
            Save
          </Button>
          {dirty && (
            <span className="text-muted-foreground text-xs">
              Unsaved changes
            </span>
          )}
          {status === 'saved' && !dirty && (
            <span role="status" className="text-xs">
              Saved
            </span>
          )}
          {status === 'error' && (
            <span role="alert" className="text-destructive text-xs">
              Could not save. Your changes are kept, try again.
            </span>
          )}
        </div>
      </div>
      <div className="space-y-2">
        <h3 className="text-sm font-medium">Freedom projection</h3>
        {dirty && (
          <p className="text-muted-foreground text-xs">
            Save planner changes first
          </p>
        )}
        <fieldset disabled={dirty || isPending} className="min-w-0">
          <FreedomAssumptionsForm
            assumptions={assumptions}
            currentYear={new Date().getFullYear()}
            onSave={saveFreedom}
            isSaving={isPending}
          />
        </fieldset>
        {freedomError && (
          <p role="alert" className="text-destructive text-xs">
            Could not save the assumptions. Try again.
          </p>
        )}
      </div>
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
          <PlannerEditors server={settings.data ?? DEFAULT_PLANNER_SETTINGS} />
        )}
      </CardContent>
    </Card>
  );
}

'use client';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { DataTable, TableFrame } from '@/components/widgets';
import { useAmountVisibility } from '@/features/privacy';
import { useSalaryRecords } from '@/features/salary';
import { formatSGDWhole } from '@/lib/utils/currency';
import { useMemo, useState } from 'react';
import {
  buildFreedomInput,
  buildLeverContext,
  cpfFromSnapshot,
  useDividendAvgMonthly,
  useFreedomAssumptions,
} from '../hooks/use-freedom-inputs';
import { usePlannerSettings } from '../hooks/use-planner-settings';
import {
  DEFAULT_RETURN_SPREAD_PCT,
  computeFreedomLevers,
  projectFreedom,
  visibleFreedomLevers,
  type FreedomProjection,
} from '../lib/freedom-projection';
import {
  DEFAULT_PLANNER_SETTINGS,
  plannerFormSettings,
} from '../lib/planner-figures';
import { sumByCategory, type SalaryPlanInput } from '../lib/salary-plan';
import type { SnapshotData } from '../types';
import { DividendAllowanceSettings } from './dividend-allowance-settings';
import { DividendCoverageSection } from './dividend-coverage-section';
import { FreedomAssumptionsForm } from './freedom-assumptions-form';
import {
  CAP_YEARS,
  formatLever,
  formatMonthLabel,
  freedomSummary,
  monthsByYear,
  plural,
} from './freedom-format';
import { PlanningScenarios } from './planning-scenarios';
import type { PlannerValues } from './salary-planner';

const MAX_TABLE_ROWS = 60;

interface FreedomCardProps {
  planner: PlannerValues;
  snapshot: SnapshotData | undefined;
}

function RunLine({
  label,
  run,
}: {
  label: string;
  run: FreedomProjection['base'];
}) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="tabular-nums">
        {run.date === null
          ? `Not within ${CAP_YEARS} years`
          : formatMonthLabel(run.date)}
      </dd>
    </div>
  );
}

export function FreedomCard({ planner, snapshot }: FreedomCardProps) {
  const { mask } = useAmountVisibility();
  const [now] = useState(() => new Date());
  const [showAllLevers, setShowAllLevers] = useState(false);
  const dividendAvgMonthly = useDividendAvgMonthly();
  const { assumptions, save, isSaving, persisted } = useFreedomAssumptions();
  const { data: savedSettings } = usePlannerSettings();
  const { data: salaryRecords } = useSalaryRecords();

  const input = useMemo(
    () =>
      buildFreedomInput({
        planner,
        snapshot,
        assumptions,
        dividendAvgMonthly,
        now,
      }),
    [planner, snapshot, assumptions, dividendAvgMonthly, now]
  );
  const projection = useMemo(() => projectFreedom(input), [input]);
  const levers = useMemo(
    () =>
      computeFreedomLevers(input, buildLeverContext(planner, snapshot), {
        maskName: mask,
      }),
    [input, planner, snapshot, mask]
  );

  const live = useMemo(
    () => ({
      input,
      goalsMonthly: planner.goalsMonthly,
      budgetsMonthly: planner.budgetsMonthly,
      householdIncluded: planner.householdIncluded,
    }),
    [input, planner]
  );
  // Starts from saved settings, as the live date does, so that an unedited
  // what-if lands on the same month.
  const scenarioInputs = (): SalaryPlanInput => {
    const { insurancePct, ...settings } = plannerFormSettings(
      savedSettings ?? DEFAULT_PLANNER_SETTINGS
    );
    const deduction = planner.goalsMonthly + planner.budgetsMonthly;
    return {
      ...settings,
      insurancePctInput: insurancePct,
      salary:
        salaryRecords?.findLast((record) =>
          record.lines.some((line) => line.type === 'salary')
        )?.recurring ?? 0,
      expenses: planner.expenses,
      currentSavings: sumByCategory(snapshot?.entries ?? [], 'savings'),
      currentBonds: sumByCategory(snapshot?.entries ?? [], 'bonds'),
      ...(deduction > 0 ? { householdMonthlyDeduction: deduction } : {}),
    };
  };

  const usable =
    projection.status === 'ok' || projection.status === 'no_portfolio';
  const money = (value: number) => mask(formatSGDWhole(value));

  return (
    <Card>
      <CardHeader>
        <CardTitle>Financial freedom</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-1">
          <p className="text-sm">{freedomSummary(projection)}</p>
          {assumptions.realReturnPct !== null &&
            assumptions.withdrawalRatePct !== null && (
              <p className="text-muted-foreground text-xs">
                Assumes {assumptions.realReturnPct}% real return (+/-{' '}
                {DEFAULT_RETURN_SPREAD_PCT}), {assumptions.withdrawalRatePct}%
                withdrawal rate.
              </p>
            )}
          {!persisted && (
            <p className="text-muted-foreground text-xs">
              Not saved yet. These assumptions are used for this session only.
            </p>
          )}
          <p className="text-muted-foreground text-xs">
            Projection from your own assumptions, not a forecast or advice.
          </p>
        </div>

        <div className="space-y-5">
          <section className="space-y-2">
            <h3 className="text-sm font-medium">Your assumptions</h3>
            {/* The form copies its values when it mounts, so it waits for them. */}
            {savedSettings !== undefined && (
              <FreedomAssumptionsForm
                assumptions={assumptions}
                currentYear={now.getFullYear()}
                onSave={save}
                isSaving={isSaving}
              />
            )}
            <p className="text-muted-foreground text-xs">
              Living cost is your planner expenses, expense buffer and household
              budgets. Insurance, tithe and allowance are not included. All
              figures are in today&apos;s money.
            </p>
          </section>

          {usable && (
            <>
              <section className="space-y-2">
                <h3 className="text-sm font-medium">Dates</h3>
                <dl className="space-y-1">
                  <RunLine label="Low case" run={projection.low} />
                  <RunLine label="Base case" run={projection.base} />
                  <RunLine label="High case" run={projection.high} />
                </dl>
                {projection.freedomNumber !== null && (
                  <p className="text-sm">
                    Freedom number: {money(projection.freedomNumber)}
                  </p>
                )}
                <p className="text-sm">
                  Invested portfolio: {money(input.portfolio)}
                </p>
                {cpfFromSnapshot(snapshot) > 0 && (
                  <p className="text-muted-foreground text-xs">
                    CPF (locked): {money(cpfFromSnapshot(snapshot))} (not
                    counted)
                  </p>
                )}
                {projection.onTrackForTarget !== null &&
                  assumptions.targetYear !== null && (
                    <p className="text-sm">
                      {projection.onTrackForTarget
                        ? `On track for your target year of ${mask(assumptions.targetYear)}.`
                        : `Not on track for your target year of ${mask(assumptions.targetYear)} at this pace.`}
                    </p>
                  )}
              </section>

              <YearlyTable projection={projection} now={now} money={money} />

              <section className="space-y-1 text-sm">
                <h3 className="text-sm font-medium">Context</h3>
                {planner.householdIncluded ? (
                  projection.householdMovesMonths !== null && (
                    <p>
                      {projection.householdMovesMonths === 0
                        ? 'Household goals do not move your date.'
                        : `Household goals move your date by ${plural(Math.abs(projection.householdMovesMonths), 'month')}.`}
                    </p>
                  )
                ) : (
                  <p className="text-muted-foreground">
                    Household goals not included.
                  </p>
                )}
                <p>
                  {projection.savingsRatePct === null
                    ? 'Add a salary to see a savings rate.'
                    : `Savings rate ${mask(`${Math.round(projection.savingsRatePct)}%`)} of take-home.`}
                </p>
                <DividendCoverageSection
                  ttmMonthlyAvg={dividendAvgMonthly}
                  monthlyLivingCost={input.annualCost / 12}
                  money={money}
                  thresholdPct={
                    savedSettings?.dividendSpendThresholdPct ?? undefined
                  }
                  sharePct={savedSettings?.dividendSpendSharePct ?? undefined}
                />
                <DividendAllowanceSettings />
                {planner.safetyRelease && (
                  <p className="text-muted-foreground">
                    Once your safety goals are funded (around month{' '}
                    {planner.safetyRelease.fromMonth}),{' '}
                    {money(planner.safetyRelease.monthly)} a month is assumed to
                    join your investing.
                  </p>
                )}
              </section>

              {levers.length > 0 && (
                <section className="space-y-2">
                  <h3 className="text-sm font-medium">What could move it</h3>
                  <ul className="space-y-1 text-sm">
                    {(showAllLevers
                      ? levers
                      : visibleFreedomLevers(levers).shown
                    ).map((lever, index) => (
                      <li key={`${lever.kind}-${index}`}>
                        {formatLever(lever, mask, planner.expenseBasis)}
                      </li>
                    ))}
                  </ul>
                  {visibleFreedomLevers(levers).rest.length > 0 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setShowAllLevers((all) => !all)}
                    >
                      {showAllLevers ? 'Show fewer' : 'Show all'}
                    </Button>
                  )}
                </section>
              )}
            </>
          )}
        </div>

        {/* A what-if captures these, so it waits for them to be read. */}
        {savedSettings !== undefined && salaryRecords !== undefined && (
          <PlanningScenarios
            sourceSnapshotMonth={snapshot?.id}
            inputs={scenarioInputs()}
            live={live}
          />
        )}
      </CardContent>
    </Card>
  );
}

function YearlyTable({
  projection,
  now,
  money,
}: {
  projection: FreedomProjection;
  now: Date;
  money: (value: number) => string;
}) {
  if (projection.yearly.length === 0) return null;
  const total = projection.base.months ?? CAP_YEARS * 12;
  const counts = monthsByYear(now, total);
  const rows = projection.yearly.slice(0, MAX_TABLE_ROWS);
  return (
    <TableFrame
      title="Year by year (base case)"
      footer={
        projection.yearly.length > MAX_TABLE_ROWS && (
          <p className="text-muted-foreground text-xs">
            Showing the first {MAX_TABLE_ROWS} years.
          </p>
        )
      }
    >
      <DataTable
        rows={rows}
        getRowKey={(row) => String(row.year)}
        columns={[
          {
            header: 'Year',
            className: 'whitespace-nowrap',
            cell: (row) => {
              const months = counts.get(row.year) ?? 12;
              return (
                <>
                  {row.year}
                  {months < 12 && (
                    <span className="text-muted-foreground text-xs">
                      {' '}
                      ({plural(months, 'month')})
                    </span>
                  )}
                </>
              );
            },
          },
          {
            header: 'Invested a month',
            align: 'right',
            cell: (row) => money(row.invested / (counts.get(row.year) ?? 12)),
          },
          {
            header: 'End balance',
            align: 'right',
            cell: (row) => money(row.endBalance),
          },
        ]}
      />
    </TableFrame>
  );
}

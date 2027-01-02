'use client';

import { useMemo } from 'react';
import {
  projectFreedom,
  type FreedomProjection,
} from '../lib/freedom-projection';
import {
  whatIfFreedomInput,
  type LiveFreedomBasis,
} from '../lib/scenario-plan';
import type { ScenarioPayload } from '../types';
import { formatMonthLabel, plural } from './freedom-format';

interface FreedomScenarioDateProps {
  scenario: Pick<ScenarioPayload, 'model' | 'capturedAt' | 'inputs'>;
  live: LiveFreedomBasis;
}

function isProjected({ status }: FreedomProjection): boolean {
  return status === 'ok' || status === 'no_portfolio';
}

function dateText({ date, reached }: FreedomProjection['base']): string {
  if (date === null) return 'not reached within 60 years';
  return reached ? 'already reached' : formatMonthLabel(date);
}

function comparison(
  whatIf: FreedomProjection['base'],
  live: FreedomProjection['base']
): string {
  if (whatIf.months === null || live.months === null) {
    return whatIf.months === live.months
      ? ', same as your live date'
      : `; your live date: ${dateText(live)}`;
  }
  const difference = whatIf.months - live.months;
  if (difference === 0) return ', same as your live date';
  return `, ${plural(Math.abs(difference), 'month')} ${difference > 0 ? 'later' : 'earlier'} than your live date`;
}

/** Read-only freedom date for a hypothetical plan, set against the live one. */
export function FreedomScenarioDate({
  scenario,
  live,
}: FreedomScenarioDateProps) {
  const projection = useMemo(
    () => projectFreedom(whatIfFreedomInput(live, scenario)),
    [live, scenario]
  );
  const liveProjection = useMemo(
    () => projectFreedom(live.input),
    [live.input]
  );

  if (!isProjected(projection)) return null;

  return (
    <div className="space-y-1">
      <p className="text-sm" data-testid="scenario-freedom-date">
        <span className="text-muted-foreground">What-if freedom date: </span>
        {dateText(projection.base)}
        {/* A live plan with no projection has no date to compare against. */}
        {isProjected(liveProjection) &&
          comparison(projection.base, liveProjection.base)}
        <span className="text-muted-foreground">
          {' '}
          (at {live.input.realReturnPct}% real return,{' '}
          {live.input.withdrawalRatePct}% withdrawal rate)
        </span>
      </p>
      <p className="text-muted-foreground text-xs">
        {live.householdIncluded
          ? "Uses today's portfolio, household and assumptions."
          : 'Household goals not included, as in your live date.'}
      </p>
    </div>
  );
}

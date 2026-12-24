'use client';

import { Button } from '@/components/ui/button';
import { useAmountVisibility } from '@/features/privacy';
import { PAGE_ROUTES } from '@/lib/constants/routes';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import {
  buildFreedomInput,
  useDividendAvgMonthly,
  useFreedomAssumptions,
} from '../hooks/use-freedom-inputs';
import { projectFreedom } from '../lib/freedom-projection';
import type { SnapshotData } from '../types';
import { freedomSummary } from './freedom-format';
import type { PlannerValues } from './salary-planner';

/**
 * Home's glance at the freedom projection. The summary sentence carries a
 * progress percentage and a direction, so it is masked as a whole rather than
 * piece by piece.
 */
export function FreedomSummaryLine({
  planner,
  snapshot,
  onOpen,
}: {
  planner: PlannerValues;
  snapshot: SnapshotData | undefined;
  /** Opens the projection in place; without it the line links to the plan. */
  onOpen?: () => void;
}) {
  const { mask } = useAmountVisibility();
  const [now] = useState(() => new Date());
  const dividendAvgMonthly = useDividendAvgMonthly();
  const { assumptions } = useFreedomAssumptions();

  const summary = useMemo(
    () =>
      freedomSummary(
        projectFreedom(
          buildFreedomInput({
            planner,
            snapshot,
            assumptions,
            dividendAvgMonthly,
            now,
          })
        )
      ),
    [planner, snapshot, assumptions, dividendAvgMonthly, now]
  );

  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 rounded-xl border px-4 py-3 text-sm">
      <p>
        <span className="font-medium">Financial freedom</span>{' '}
        <span className="text-muted-foreground">{mask(summary)}</span>
      </p>
      {onOpen ? (
        <Button
          type="button"
          variant="link"
          className="text-foreground h-auto p-0 font-medium underline underline-offset-4"
          onClick={onOpen}
        >
          Open your plan
        </Button>
      ) : (
        <Link
          href={PAGE_ROUTES.PLAN}
          className="font-medium underline underline-offset-4"
        >
          Open your plan
        </Link>
      )}
    </div>
  );
}

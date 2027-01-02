'use client';

import {
  HouseholdRecommendations,
  HouseholdYearTable,
  type HouseholdPlan,
  type HouseholdPlanInput,
  type HouseholdRecommendation,
} from '@/features/household';
import { useAmountVisibility } from '@/features/privacy';
import { PAGE_ROUTES } from '@/lib/constants/routes';
import { formatSGD } from '@/lib/utils/currency';
import Link from 'next/link';

function goalHref(goalId: string): string {
  return `${PAGE_ROUTES.HOUSEHOLD}/goals/${goalId}`;
}

interface HouseholdBreakdownProps {
  input: HouseholdPlanInput;
  plan: HouseholdPlan;
  recommendations: HouseholdRecommendation[];
  now: Date;
}

/** Per-goal monthly figures, budgets, the per-year table and plan notes behind the Household row. */
export function HouseholdBreakdown({
  input,
  plan,
  recommendations,
  now,
}: HouseholdBreakdownProps) {
  const { mask } = useAmountVisibility();
  const goalNames = new Map(input.goals.map((goal) => [goal.id, goal.name]));
  const goalLines = plan.perGoal.filter((goal) => goal.monthly > 0);

  return (
    <div className="space-y-3">
      <p className="font-medium">
        Set aside {mask(formatSGD(plan.monthly))} this month
      </p>
      <ul className="space-y-0.5">
        {goalLines.map((goal) => (
          <li
            key={goal.goalId}
            className="flex justify-between gap-2 pointer-coarse:items-center"
          >
            <Link
              href={goalHref(goal.goalId)}
              className="min-w-0 break-words underline pointer-coarse:py-2.5"
            >
              {mask(goalNames.get(goal.goalId) ?? 'Goal')}
            </Link>
            <span className="shrink-0 whitespace-nowrap tabular-nums">
              {mask(formatSGD(goal.monthly))} a month
            </span>
          </li>
        ))}
        {plan.budgetsMonthly > 0 && (
          <li className="flex justify-between gap-2">
            <span>Spending budgets</span>
            <span className="tabular-nums">
              {mask(formatSGD(plan.budgetsMonthly))} a month
            </span>
          </li>
        )}
        {goalLines.length === 0 && plan.budgetsMonthly === 0 && (
          <li className="text-muted-foreground">Nothing to set aside.</li>
        )}
      </ul>
      <p className="text-muted-foreground">
        Don&apos;t also log your share of a household goal or budget as a
        personal expense; it would be counted twice.
      </p>
      <HouseholdYearTable schedule={plan.schedule} goals={input.goals} />
      <HouseholdRecommendations recommendations={recommendations} now={now} />
    </div>
  );
}

interface HouseholdNoteProps {
  /** Nothing has been read yet. */
  loading: boolean;
  input: HouseholdPlanInput | undefined;
}

/** What the headline figure assumes about the household; its row says the rest. */
export function HouseholdNote({ loading, input }: HouseholdNoteProps) {
  if (loading)
    return (
      <p className="text-muted-foreground text-xs">
        Loading household commitments. Household not included yet.
      </p>
    );
  if (input?.state === 'ready' && input.isDefaultSplit)
    return (
      <p className="text-muted-foreground text-xs">
        Using a 50/50 household split.{' '}
        <Link href={PAGE_ROUTES.HOUSEHOLD} className="underline">
          Set your agreed split
        </Link>
        .
      </p>
    );
  return null;
}

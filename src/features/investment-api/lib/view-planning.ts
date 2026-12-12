import {
  derivePersonalReserves,
  pensionBalances,
  type PersonalSurplusInput,
  type SnapshotData,
} from '@/features/assets';
import type { HouseholdPlanInput } from '@/features/household';
import {
  PLANNING_MAX_GOALS,
  planningViewSchema,
  type PlanningView,
} from '@/lib/api-v1/view-schemas';

export {
  PLANNING_MAX_GOALS,
  PLANNING_MAX_MONEY,
  planningViewSchema,
  type PlanningView,
} from '@/lib/api-v1/view-schemas';

type Snapshot = Pick<SnapshotData, 'id' | 'entries'>;

/** Latest snapshot's CPF and SRS balances; null when there is none or any account name does not map. */
export function buildCpf(
  snapshots: readonly Snapshot[]
): PlanningView['cpf'] | null {
  const latest = snapshots.at(-1);
  if (!latest) return null;
  if (!latest.entries.some((entry) => entry.category === 'pension'))
    return null;
  const { balances, unmapped } = pensionBalances(latest.entries);
  if (unmapped > 0) return null;
  return {
    oa: balances.OA,
    sa: balances.SA,
    ma: balances.MA,
    ra: balances.RA,
    srs: balances.SRS,
    as_of: latest.id,
  };
}

/** The same targets the summary's surplus uses; null when there is no snapshot. */
export function buildReserves(
  input: PersonalSurplusInput
): PlanningView['reserves'] | null {
  const reserves = derivePersonalReserves(input);
  if (!reserves) return null;
  return {
    emergency_target: reserves.emergencyTarget,
    emergency_months: reserves.emergencyMonths,
    war_chest_target: reserves.warChestTarget,
    war_chest_months: reserves.warChestMonths,
    savings: reserves.savings,
    bonds: reserves.bonds,
  };
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function nonNegative(value: number): number {
  return Number.isFinite(value) ? Math.max(0, value) : 0;
}

/**
 * Household goals this member carries a share of. Null when there is no household, it is
 * locked, or there are more goals than fit, so a caller never reads a partial list as complete.
 */
export function buildGoals(
  household: HouseholdPlanInput
): PlanningView['goals'] | null {
  if (household.state !== 'ready') return null;
  const goals = household.goals.filter((goal) => goal.share > 0);
  if (goals.length > PLANNING_MAX_GOALS) return null;
  return goals.map((goal) => ({
    name: goal.name.slice(0, 80),
    target: nonNegative(goal.targetAmount),
    contributed: nonNegative(goal.contributed),
    remaining: nonNegative(goal.remaining),
    own_share: Math.min(1, Math.max(0, goal.share)),
    target_date:
      goal.targetDate && ISO_DATE.test(goal.targetDate.slice(0, 10))
        ? goal.targetDate.slice(0, 10)
        : null,
  }));
}

export interface PlanningInputs {
  now: Date;
  /** Oldest first; undefined while loading. */
  snapshots?: readonly Snapshot[];
  /** Undefined while snapshots, settings or expenses are loading. */
  reserves?: PersonalSurplusInput;
  /** Undefined while loading or after a failed read. */
  household?: HouseholdPlanInput;
  /** Undefined while loading; null when unset. */
  birthYear?: number | null;
}

/**
 * Builds the `planning` view from whatever has loaded. Returns null until at least one key is
 * known, so an empty view never replaces a complete one.
 */
export function buildPlanningView(input: PlanningInputs): PlanningView | null {
  const cpf = input.snapshots ? buildCpf(input.snapshots) : null;
  const reserves = input.reserves ? buildReserves(input.reserves) : null;
  const goals = input.household ? buildGoals(input.household) : null;
  const birthYear =
    typeof input.birthYear === 'number' && Number.isInteger(input.birthYear)
      ? input.birthYear
      : null;
  const view = {
    v: 1 as const,
    as_of: input.now.toISOString().slice(0, 10),
    ...(cpf ? { cpf } : {}),
    ...(reserves ? { reserves } : {}),
    ...(goals ? { goals } : {}),
    ...(birthYear !== null ? { birth_year: birthYear } : {}),
  };
  if (Object.keys(view).length === 2) return null;
  const parsed = planningViewSchema.safeParse(view);
  return parsed.success ? parsed.data : null;
}

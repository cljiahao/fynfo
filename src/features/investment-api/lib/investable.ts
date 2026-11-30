import type { MarketBudgets } from '@/features/assets';

export type MarketInvestable = {
  quarterly: number;
  quarter_remaining: number;
  deployable_cash: number;
};

export type Investable = { sg: MarketInvestable; us: MarketInvestable };

function market(budget: MarketBudgets['sg']): MarketInvestable {
  return {
    quarterly: budget.quarterly,
    quarter_remaining: budget.quarterRemaining,
    deployable_cash: budget.deployableCash,
  };
}

/**
 * The planner's per-market budgets in the published shape. Null when the budgets are
 * missing or not usable numbers, so callers are never sent invented zeros.
 */
export function toInvestable(budgets: MarketBudgets | null): Investable | null {
  if (budgets === null) return null;
  const result = { sg: market(budgets.sg), us: market(budgets.us) };
  const valid = [result.sg, result.us].every((m) =>
    Object.values(m).every((v) => Number.isFinite(v) && v >= 0)
  );
  return valid ? result : null;
}

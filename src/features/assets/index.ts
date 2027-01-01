export { getPlannerSettings } from './actions/planner-actions';
export { getScenarios } from './actions/scenario-actions';
export { getSnapshots } from './actions/snapshot-actions';
export * from './components';
export { FreedomAssumptionsForm } from './components/freedom-assumptions-form';
export { PlannerSettingsSheet } from './components/planner-settings-sheet';
export type { PlannerSettingsValues } from './components/planner-settings-sheet';
export {
  CATEGORY_LABELS,
  DEFAULT_EMERGENCY_MONTHS,
  DEFAULT_WAR_CHEST_MONTHS,
  EXPENSE_TREND_WINDOW_MONTHS,
  INVESTMENT_CATEGORIES,
  PLANNER_KEY,
  SNAPSHOTS_KEY,
} from './constants';
export * from './hooks';
export {
  useExpensesChoice,
  useExpensesChoiceAtMount,
  useExpensesOverride,
} from './hooks/use-expenses-override';
export {
  computeExpenseDriftPct,
  useFreedomAssumptions,
} from './hooks/use-freedom-inputs';
export { useUpsertPlannerSettings } from './hooks/use-planner-settings';
export {
  calculateMoMChange,
  calculateTotal,
  getLatestSnapshot,
  getPreviousSnapshot,
} from './lib/calculations';
export { computeDividendCoverage } from './lib/dividend-coverage';
export {
  computeFreedomLevers,
  projectFreedom,
  visibleFreedomLevers,
} from './lib/freedom-projection';
export type {
  FreedomGoalEnd,
  FreedomInput,
  FreedomLever,
  FreedomProjection,
  FreedomRun,
  FreedomStatus,
  FreedomYear,
  LeverContext,
  LeverOptions,
} from './lib/freedom-projection';
export {
  PENSION_ACCOUNTS,
  normalizePensionAccount,
  pensionBalances,
  type PensionAccount,
} from './lib/pension-account';
export {
  derivePersonalReserves,
  derivePersonalSurplus,
} from './lib/personal-surplus';
export type {
  PersonalReserves,
  PersonalSurplusInput,
} from './lib/personal-surplus';
export {
  plannerExpensesOverride,
  resolvePlannerExpenses,
} from './lib/planner-expenses';
export type {
  ExpensesBasis,
  ExpensesChoice,
  PlannerExpenses,
} from './lib/planner-expenses';
export { DEFAULT_PLANNER_SETTINGS } from './lib/planner-figures';
export { EMPTY_PLANNER_VALUES } from './lib/planner-values';
export type { PlannerValues } from './lib/planner-values';
export {
  calcRecentAvgExpense,
  computeSalaryPlan,
  sumByCategory,
} from './lib/salary-plan';
export type {
  AssetCategory,
  ChartDataPoint,
  PlannerSettingsData,
  ScenarioRecord,
  SnapshotData,
  SnapshotRecord,
} from './types';

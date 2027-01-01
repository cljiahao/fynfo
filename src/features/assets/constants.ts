import { chartColors } from '@/lib/chart-palette';
import type { AssetCategory } from './types';

export const DEFAULT_EMERGENCY_MONTHS = 3;
export const DEFAULT_WAR_CHEST_MONTHS = 9;
export const DEFAULT_INSURANCE_PCT = 5;
/** The safety funds' gap is set aside over this many months, not all at once. */
export const SAFETY_TOP_UP_MONTHS = 9;

/** Fractions of monthly living cost that dividends cover. */
export const DIVIDEND_COVERAGE_MILESTONES: readonly number[] = [
  0.1, 0.25, 0.5, 1,
];
export const DEFAULT_DIVIDEND_SPEND_THRESHOLD_PCT = 25;
export const DEFAULT_DIVIDEND_SPEND_SHARE_PCT = 50;

export const EXPENSE_TREND_WINDOW_MONTHS = 3;
/** Below this absolute percent the trend reads as steady. */
export const EXPENSE_TREND_STEADY_PCT = 5;

export const CATEGORIES: AssetCategory[] = [
  'savings',
  'bonds',
  'stocks',
  'etf',
  'non_equity',
  'crypto',
  'pension',
];

export const CATEGORY_LABELS: Record<AssetCategory, string> = {
  savings: 'Savings',
  bonds: 'Bonds',
  stocks: 'Stocks',
  etf: 'ETF',
  non_equity: 'Non Equity',
  crypto: 'Crypto',
  pension: 'Pension',
};

export const CATEGORY_COLORS = chartColors<AssetCategory>({
  savings: 1,
  bonds: 4,
  stocks: 3,
  etf: 2,
  non_equity: 5,
  crypto: 7,
  pension: 12,
});

// Categories that roll up into "Total Investment" on the chart
export const INVESTMENT_CATEGORIES: AssetCategory[] = [
  'stocks',
  'etf',
  'non_equity',
  'crypto',
];

export const SCENARIO_SLICES = [
  {
    label: 'Savings',
    amount: 'savingsAmt',
    percent: 'savingsPct',
    color: 'var(--chart-1)',
  },
  {
    label: 'Expenses',
    amount: 'expensesAmt',
    percent: 'expensesPct',
    color: 'var(--loss)',
  },
  {
    label: 'Buffer',
    amount: 'bufferAmt',
    percent: 'bufferPct',
    color: 'var(--cat-10)',
    hiddenWhenZero: true,
  },
  {
    label: 'Insurance',
    amount: 'insuranceAmt',
    percent: 'insurancePct',
    color: 'var(--warning)',
  },
  {
    label: 'Investment',
    amount: 'investmentAmt',
    percent: 'investmentPct',
    color: 'var(--gain)',
  },
  {
    label: 'Tithe',
    amount: 'titheAmt',
    percent: 'tithePct',
    color: 'var(--chart-5)',
    enabled: 'titheEnabled',
  },
  {
    label: 'Allowance',
    amount: 'allowanceAmt',
    percent: 'allowancePct',
    color: 'var(--chart-6)',
    enabled: 'allowanceEnabled',
  },
] as const;

export const SNAPSHOTS_KEY = ['snapshots'] as const;

export const PLANNER_KEY = ['planner-settings'] as const;

/** Cap on how many months a household shortfall is projected over. */
export const SHORTFALL_IMPACT_MONTHS = 12;

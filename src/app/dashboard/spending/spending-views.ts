import type { ExpenseAddMode } from '@/features/expenses';
import {
  PAGE_ROUTES,
  SPENDING_SETUP_APPLE_PAY,
  SPENDING_SETUP_PARAM,
} from '@/lib/constants/routes';

export const SPENDING_ADD_MANUAL = 'manual';
export const SPENDING_ADD_IMPORT = 'import';

export const SPENDING_VIEWS = ['overview', 'transactions', 'rules'] as const;
export type SpendingView = (typeof SPENDING_VIEWS)[number];
export const DEFAULT_SPENDING_VIEW: SpendingView = 'overview';

export const SPENDING_REVIEW_PARAM = 'review';
export const ADD_EXPENSE_BUTTON_ID = 'add-expense';
export type SpendingSetup = typeof SPENDING_SETUP_APPLE_PAY;

export function parseSpendingSetup(
  value: string | null | undefined
): SpendingSetup | null {
  return value === SPENDING_SETUP_APPLE_PAY ? value : null;
}

export function parseSpendingAdd(
  value: string | null | undefined
): ExpenseAddMode | null {
  if (value === SPENDING_ADD_MANUAL || value === SPENDING_ADD_IMPORT)
    return value;
  return null;
}

/** Unknown or missing values fall back to Overview so stale links still land. */
export function parseSpendingView(
  value: string | null | undefined
): SpendingView {
  return SPENDING_VIEWS.find((view) => view === value) ?? DEFAULT_SPENDING_VIEW;
}

/** Builds the Spending page URL; only params that differ from the defaults appear. */
export function spendingHref({
  add,
  view,
  review = false,
  setup,
}: {
  add?: ExpenseAddMode | null;
  view?: SpendingView;
  review?: boolean;
  setup?: SpendingSetup | null;
} = {}): string {
  const query = [
    view && view !== DEFAULT_SPENDING_VIEW ? `view=${view}` : null,
    add ? `add=${add}` : null,
    review ? `${SPENDING_REVIEW_PARAM}=1` : null,
    setup ? `${SPENDING_SETUP_PARAM}=${setup}` : null,
  ].filter((part) => part !== null);
  return query.length
    ? `${PAGE_ROUTES.SPENDING}?${query.join('&')}`
    : PAGE_ROUTES.SPENDING;
}

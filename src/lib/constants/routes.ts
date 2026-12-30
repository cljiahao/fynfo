export const PAGE_ROUTES = {
  HOME: '/',
  DASHBOARD: '/dashboard',
  LOGIN: '/login',
  AUTH_CALLBACK: '/auth/callback',
  WEALTH: '/dashboard/wealth',
  INCOME: '/dashboard/income',
  SPENDING: '/dashboard/spending',
  PLAN: '/dashboard/plan',
  EXPENSE_CAPTURE: '/dashboard/expenses/capture',
  HOUSEHOLD: '/dashboard/household',
  PROFILE: '/dashboard/profile',
  API_CALLERS: '/dashboard/settings/api-callers',
  SETTINGS: '/dashboard/settings',
  ADMIN: '/dashboard/admin',
  EXPENSES: '/dashboard/expenses',
} as const;

export const SPENDING_SETUP_PARAM = 'setup';
export const SPENDING_SETUP_APPLE_PAY = 'apple-pay';
export const APPLE_PAY_SETUP_HREF =
  `${PAGE_ROUTES.SPENDING}?${SPENDING_SETUP_PARAM}=${SPENDING_SETUP_APPLE_PAY}` as const;

export const INCOME_ADD_RECORD = 'record';
/** Income, with the salary record form open. */
export const INCOME_ADD_RECORD_HREF =
  `${PAGE_ROUTES.INCOME}?add=${INCOME_ADD_RECORD}` as const;

/** Spending, on the merchant Rules tab. */
export const SPENDING_RULES_HREF =
  `${PAGE_ROUTES.SPENDING}?view=rules` as const;

export const SPENDING_EXPENSE_PARAM = 'expense';
/** Spending, opened at one expense in the Transactions table. */
export function spendingExpenseHref(id: string): string {
  return `${PAGE_ROUTES.SPENDING}?view=transactions&${SPENDING_EXPENSE_PARAM}=${encodeURIComponent(id)}`;
}

export const API_ROUTES = {
  HEALTH: '/api/health',
  VAULT: '/api/vault',
  TRACK: '/api/track',
  CAPTURE: '/api/capture',
} as const;

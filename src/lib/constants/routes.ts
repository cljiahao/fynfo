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
} as const;

export const SPENDING_SETUP_PARAM = 'setup';
export const SPENDING_SETUP_APPLE_PAY = 'apple-pay';
export const APPLE_PAY_SETUP_HREF =
  `${PAGE_ROUTES.SPENDING}?${SPENDING_SETUP_PARAM}=${SPENDING_SETUP_APPLE_PAY}` as const;

export const API_ROUTES = {
  HEALTH: '/api/health',
  VAULT: '/api/vault',
  TRACK: '/api/track',
  CAPTURE: '/api/capture',
} as const;

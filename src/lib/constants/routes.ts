export const PAGE_ROUTES = {
  HOME: '/',
  DASHBOARD: '/dashboard',
  LOGIN: '/login',
  AUTH_CALLBACK: '/auth/callback',
  ENTRY: '/dashboard/entry',
  WEALTH: '/dashboard/wealth',
  ASSETS: '/dashboard/assets',
  SALARY: '/dashboard/salary',
  INCOME: '/dashboard/income',
  SPENDING: '/dashboard/spending',
  EQUITY: '/dashboard/equity',
  EXPENSES: '/dashboard/expenses',
  EXPENSE_CAPTURE: '/dashboard/expenses/capture',
  HOUSEHOLD: '/dashboard/household',
  PROFILE: '/dashboard/profile',
  INVESTMENTS: '/dashboard/investments',
  API_CALLERS: '/dashboard/settings/api-callers',
  SETTINGS: '/dashboard/settings',
} as const;

export const API_ROUTES = {
  HEALTH: '/api/health',
  VAULT: '/api/vault',
  TRACK: '/api/track',
} as const;

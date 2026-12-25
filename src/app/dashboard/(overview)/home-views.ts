import { PAGE_ROUTES } from '@/lib/constants/routes';
import { spendingHref } from '../spending/spending-views';

export type HomeTarget = { kind: 'home' } | { kind: 'redirect'; href: string };

// `investing`, because `?view=investments` belongs to the redirect below.
export const HOME_VIEWS = ['overview', 'plan', 'investing', 'freedom'] as const;

export type HomeView = (typeof HOME_VIEWS)[number];

/** Unknown or missing values fall back to Overview. */
export function parseHomeView(value: string | null | undefined): HomeView {
  return HOME_VIEWS.find((view) => view === value) ?? 'overview';
}

export function homeHref(view: HomeView): string {
  return view === 'overview'
    ? PAGE_ROUTES.DASHBOARD
    : `${PAGE_ROUTES.DASHBOARD}?view=${view}`;
}

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** Sends the retired dashboard tab names (`?view=` or `?tab=`) to their pages. */
export function resolveHomeTarget(params: {
  view?: string | string[];
  tab?: string | string[];
}): HomeTarget {
  const value = first(params.view) ?? first(params.tab);
  if (value === 'investments')
    return { kind: 'redirect', href: PAGE_ROUTES.WEALTH };
  if (value === 'review' || value === 'review-month')
    return { kind: 'redirect', href: spendingHref({ review: true }) };
  return { kind: 'home' };
}

import { PAGE_ROUTES } from '@/lib/constants/routes';
import { spendingHref } from '../spending/spending-views';

export type HomeTarget = { kind: 'home' } | { kind: 'redirect'; href: string };

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** Maps the retired dashboard tab names (`?view=` or `?tab=`) onto the tab-less Home. */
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

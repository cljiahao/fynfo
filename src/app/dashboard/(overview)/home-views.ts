import { PAGE_ROUTES } from '@/lib/constants/routes';

export type HomeTarget =
  | { kind: 'home'; reviewOpen: boolean }
  | { kind: 'redirect'; href: string };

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
  return {
    kind: 'home',
    reviewOpen: value === 'review' || value === 'review-month',
  };
}

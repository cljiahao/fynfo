import { PAGE_ROUTES } from '@/lib/constants/routes';
import { incomeHref } from '../income/income-views';
import { planHref } from '../plan/plan-views';
import { spendingHref } from '../spending/spending-views';
import type { RetiredSectionKey } from './sections';

const RETIRED_TARGETS: Record<RetiredSectionKey, string> = {
  'spending-rules': spendingHref({ view: 'rules' }),
  planner: planHref('assumptions'),
  'tax-reliefs': incomeHref({ tax: true }),
  household: PAGE_ROUTES.HOUSEHOLD,
};

/** Destination of a retired section, keeping the caller's other query params. */
export function retiredSectionHref(
  section: RetiredSectionKey,
  params: Record<string, string | string[] | undefined>
): string {
  const target = RETIRED_TARGETS[section];
  const [path, query = ''] = target.split('?');
  const merged = new URLSearchParams(query);
  for (const [key, value] of Object.entries(params)) {
    if (key === 'section' || value === undefined || merged.has(key)) continue;
    for (const entry of Array.isArray(value) ? value : [value]) {
      merged.append(key, entry);
    }
  }
  const search = merged.toString();
  return search ? `${path}?${search}` : path;
}

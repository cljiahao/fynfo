import { PAGE_ROUTES } from '@/lib/constants/routes';

export const PLAN_VIEWS = ['monthly', 'freedom', 'assumptions'] as const;

export type PlanView = (typeof PLAN_VIEWS)[number];

/** Unknown or missing values fall back to the Monthly plan tab. */
export function parsePlanView(value: string | null | undefined): PlanView {
  return PLAN_VIEWS.find((view) => view === value) ?? 'monthly';
}

export function planHref(view: PlanView): string {
  return view === 'monthly'
    ? PAGE_ROUTES.PLAN
    : `${PAGE_ROUTES.PLAN}?view=${view}`;
}

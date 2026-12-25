import { PAGE_ROUTES } from '@/lib/constants/routes';

export const WEALTH_VIEWS = [
  'overview',
  'history',
  'holdings',
  'dividends',
  'journal',
] as const;

export type WealthView = (typeof WEALTH_VIEWS)[number];

/** Old equity/assets tab names map onto the merged views; unknown falls back to overview. */
export function parseWealthView(value: string | null | undefined): WealthView {
  if (value === 'trades') return 'holdings';
  return WEALTH_VIEWS.find((view) => view === value) ?? 'overview';
}

export function wealthHref(view: WealthView): string {
  return view === 'overview'
    ? PAGE_ROUTES.WEALTH
    : `${PAGE_ROUTES.WEALTH}?view=${view}`;
}

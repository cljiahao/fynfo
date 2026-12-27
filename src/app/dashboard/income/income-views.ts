import { INCOME_ADD_RECORD, PAGE_ROUTES } from '@/lib/constants/routes';

export { INCOME_ADD_RECORD };

export const INCOME_VIEWS = ['salary', 'tax'] as const;

export type IncomeView = (typeof INCOME_VIEWS)[number];

/** Unknown or missing values fall back to the Salary tab. */
export function parseIncomeView(value: string | null | undefined): IncomeView {
  return INCOME_VIEWS.find((view) => view === value) ?? 'salary';
}

/** Builds the Income page URL; only the tax view and add-record params that are set appear in the query. */
export function incomeHref({
  tax = false,
  add = false,
}: {
  tax?: boolean;
  add?: boolean;
} = {}): string {
  const query = [
    tax ? 'view=tax' : null,
    add ? `add=${INCOME_ADD_RECORD}` : null,
  ].filter((part) => part !== null);
  return query.length
    ? `${PAGE_ROUTES.INCOME}?${query.join('&')}`
    : PAGE_ROUTES.INCOME;
}

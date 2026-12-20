import { PAGE_ROUTES } from '@/lib/constants/routes';

export const INCOME_ADD_RECORD = 'record';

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

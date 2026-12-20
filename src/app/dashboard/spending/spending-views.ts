import type { ExpenseAddMode } from '@/features/expenses';
import { PAGE_ROUTES } from '@/lib/constants/routes';

export const SPENDING_ADD_MANUAL = 'manual';
export const SPENDING_ADD_IMPORT = 'import';

export function parseSpendingAdd(
  value: string | null | undefined
): ExpenseAddMode | null {
  if (value === SPENDING_ADD_MANUAL || value === SPENDING_ADD_IMPORT)
    return value;
  return null;
}

/** Builds the Spending page URL; the add param appears only when a panel is requested. */
export function spendingHref({
  add,
}: { add?: ExpenseAddMode | null } = {}): string {
  return add ? `${PAGE_ROUTES.SPENDING}?add=${add}` : PAGE_ROUTES.SPENDING;
}

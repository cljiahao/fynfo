import { redirect } from 'next/navigation';
import {
  SPENDING_ADD_IMPORT,
  SPENDING_ADD_MANUAL,
  spendingHref,
} from '../spending/spending-views';

type Param = string | string[] | undefined;

const first = (value: Param) => (Array.isArray(value) ? value[0] : value);

export default async function ExpensesRedirect({
  searchParams,
}: {
  searchParams: Promise<{ add?: Param; tab?: Param; view?: Param }>;
}): Promise<never> {
  const { add, tab, view } = await searchParams;
  const wantsImport =
    first(add) === SPENDING_ADD_IMPORT ||
    first(tab) === SPENDING_ADD_IMPORT ||
    first(view) === SPENDING_ADD_IMPORT;
  const wantsAdd = first(add) !== undefined;
  redirect(
    spendingHref({
      add: wantsImport
        ? SPENDING_ADD_IMPORT
        : wantsAdd
          ? SPENDING_ADD_MANUAL
          : null,
    })
  );
}

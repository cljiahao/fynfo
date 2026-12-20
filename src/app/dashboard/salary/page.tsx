import { redirect } from 'next/navigation';
import { incomeHref } from '../income/income-views';

type Param = string | string[] | undefined;

const first = (value: Param) => (Array.isArray(value) ? value[0] : value);

export default async function SalaryRedirect({
  searchParams,
}: {
  searchParams: Promise<{ view?: Param; tab?: Param; add?: Param }>;
}): Promise<never> {
  const { view, tab, add } = await searchParams;
  const target = incomeHref({
    tax: first(view) === 'tax' || first(tab) === 'tax',
    add: first(add) !== undefined,
  });
  redirect(target);
}

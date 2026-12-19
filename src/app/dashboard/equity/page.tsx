import { redirect } from 'next/navigation';
import { parseWealthView, wealthHref } from '../wealth/wealth-views';

type Param = string | string[] | undefined;

const first = (value: Param) => (Array.isArray(value) ? value[0] : value);

export default async function EquityRedirect({
  searchParams,
}: {
  searchParams: Promise<{ view?: Param; tab?: Param }>;
}): Promise<never> {
  const params = await searchParams;
  // Equity used ?tab= before the merge; both spellings keep working.
  const requested = first(params.view) ?? first(params.tab);
  if (!requested) redirect(wealthHref('holdings'));
  const view = parseWealthView(requested);
  redirect(wealthHref(view === 'overview' ? 'holdings' : view));
}

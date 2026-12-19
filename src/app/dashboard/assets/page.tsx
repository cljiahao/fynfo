import { PAGE_ROUTES } from '@/lib/constants/routes';
import { redirect } from 'next/navigation';
import { parseWealthView, wealthHref } from '../wealth/wealth-views';

export default async function AssetsRedirect({
  searchParams,
}: {
  searchParams: Promise<{ view?: string | string[] }>;
}): Promise<never> {
  const { view } = await searchParams;
  const value = Array.isArray(view) ? view[0] : view;
  if (!value) redirect(PAGE_ROUTES.WEALTH);
  redirect(wealthHref(parseWealthView(value)));
}

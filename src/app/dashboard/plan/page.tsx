import { redirect } from 'next/navigation';
import { homeHref } from '../(overview)/home-views';

export default async function PlanPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string | string[] }>;
}) {
  const { view } = await searchParams;
  redirect(homeHref(view === 'freedom' ? 'freedom' : 'plan'));
}

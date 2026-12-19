import { PAGE_ROUTES } from '@/lib/constants/routes';
import { redirect } from 'next/navigation';

export default async function EntryRedirect({
  searchParams,
}: {
  searchParams: Promise<{ edit?: string | string[] }>;
}): Promise<never> {
  const { edit } = await searchParams;
  const editId = Array.isArray(edit) ? edit[0] : edit;
  const target = new URLSearchParams({ add: 'snapshot' });
  if (editId) target.set('edit', editId);
  redirect(`${PAGE_ROUTES.WEALTH}?${target.toString()}`);
}

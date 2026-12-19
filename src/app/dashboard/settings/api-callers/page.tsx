import { PAGE_ROUTES } from '@/lib/constants/routes';
import { redirect } from 'next/navigation';

export default function ApiCallersPage() {
  redirect(`${PAGE_ROUTES.SETTINGS}?section=advanced`);
}

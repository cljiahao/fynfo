import { PAGE_ROUTES } from '@/lib/constants/routes';
import { redirect } from 'next/navigation';

export default function InvestmentsPage() {
  redirect(`${PAGE_ROUTES.SETTINGS}?section=advanced`);
}

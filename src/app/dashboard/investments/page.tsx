import { redirect } from 'next/navigation';
import { wealthHref } from '../wealth/wealth-views';

export default function InvestmentsPage() {
  redirect(wealthHref('journal'));
}

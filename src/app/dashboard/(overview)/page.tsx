import { OverviewPrefetch } from '@/features/overview';
import { redirect } from 'next/navigation';
import { DashboardOverview } from './dashboard-overview';
import { resolveHomeTarget } from './home-views';

// Per-user, vault-cookie-dependent data must remain request scoped.
export const dynamic = 'force-dynamic';

export default async function DashboardOverviewPage({
  searchParams,
}: {
  searchParams: Promise<{
    view?: string | string[];
    tab?: string | string[];
  }>;
}) {
  const target = resolveHomeTarget(await searchParams);
  if (target.kind === 'redirect') redirect(target.href);
  return (
    <OverviewPrefetch>
      <DashboardOverview reviewOpen={target.reviewOpen} />
    </OverviewPrefetch>
  );
}

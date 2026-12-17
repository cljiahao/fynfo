'use client';

import { DashboardError } from '@/components/layout';

// Client Component: Next error boundaries require one (CONSTITUTION §2.5).
export default function RouteError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  return <DashboardError error={error} reset={retry} />;
}

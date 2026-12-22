'use client';

import { PAGE_ROUTES } from '@/lib/constants/routes';
import { usePageHydrated } from '@/lib/page-hydration';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { usePublishSummaryOnUnlock } from '../hooks/use-publish-on-unlock';

/** True once the browser has had a chance to paint what the first commit rendered. */
function useAfterFirstPaint(): boolean {
  const [painted, setPainted] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const frame = requestAnimationFrame(() => {
      timer = setTimeout(() => setPainted(true), 0);
    });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, []);
  return painted;
}

function SummaryPublisher({ userId }: { userId: string }) {
  usePublishSummaryOnUnlock(userId);
  return null;
}

/**
 * Longest the publisher waits for Home's prefetched payload; a failed or slow prefetch must not
 * starve the summary, and it stays under the unlock reveal fallback.
 */
const HYDRATION_FALLBACK_MS = 4000;

/**
 * Renders nothing; mounted once inside the unlocked dashboard so the summary stays fresh.
 * Its reads are serialised behind every other server action, so on Home they wait until Home
 * has painted and its prefetched payload has hydrated. Mounting earlier would fetch the five
 * prefetched keys again, because hydration cannot cancel a fetch already in flight.
 */
export function TimelineSummaryPublisher({ userId }: { userId: string }) {
  const onHome = usePathname() === PAGE_ROUTES.DASHBOARD;
  const painted = useAfterFirstPaint();
  const hydrated = usePageHydrated();
  const gated = onHome && !(painted && hydrated);
  const [released, setReleased] = useState(false);

  // Latched so leaving and re-entering Home never unmounts a publisher that already started.
  if (!gated && !released) setReleased(true);

  useEffect(() => {
    if (!gated) return;
    const timer = setTimeout(() => setReleased(true), HYDRATION_FALLBACK_MS);
    return () => clearTimeout(timer);
  }, [gated]);

  if (gated && !released) return null;
  return <SummaryPublisher userId={userId} />;
}

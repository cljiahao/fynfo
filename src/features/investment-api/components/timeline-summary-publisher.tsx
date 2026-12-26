'use client';

import { PAGE_ROUTES } from '@/lib/constants/routes';
import { usePageHydrated } from '@/lib/page-hydration';
import { usePathname } from 'next/navigation';
import { useEffect, useEffectEvent, useState } from 'react';
import { usePublishSummaryOnUnlock } from '../hooks/use-publish-on-unlock';

/**
 * A hidden or fully covered window suspends animation frames but not timers, so the paint wait
 * needs a timer of its own.
 */
const PAINT_DEADLINE_MS = 200;

/** True once the browser has had a chance to paint what the first commit rendered. */
function useAfterFirstPaint(): boolean {
  const [painted, setPainted] = useState(false);
  useEffect(() => {
    const done = () => setPainted(true);
    let afterFrame: ReturnType<typeof setTimeout> | undefined;
    const frame = requestAnimationFrame(() => {
      afterFrame = setTimeout(done, 0);
    });
    const deadline = setTimeout(done, PAINT_DEADLINE_MS);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(afterFrame);
      clearTimeout(deadline);
    };
  }, []);
  return painted;
}

function SummaryPublisher({ userId }: { userId: string }) {
  usePublishSummaryOnUnlock(userId);
  return null;
}

/**
 * Longest the publisher waits for the page to hydrate; a page segment that never arrives must
 * not starve the summary. Long enough to outlast a cold start, because releasing early fetches
 * again what is about to hydrate.
 */
const HYDRATION_FALLBACK_MS = 10_000;

/** How the Home gate opened, so a timing capture can tell the two apart. */
type GateRelease = 'signal' | 'fallback';

/**
 * Renders nothing; mounted once inside the unlocked dashboard so the summary stays fresh.
 * It waits for the page to hydrate: a read that lands first changes what the page's first
 * render shows, away from the server's markup. Its reads are also serialised behind every
 * other server action, so on Home they wait for first paint too, and mounting earlier there
 * would fetch the prefetched keys again, because hydration cannot cancel a fetch in flight.
 */
export function TimelineSummaryPublisher({ userId }: { userId: string }) {
  const onHome = usePathname() === PAGE_ROUTES.DASHBOARD;
  const painted = useAfterFirstPaint();
  const hydrated = usePageHydrated();
  const gated = !hydrated || (onHome && !painted);
  // 'ungated' covers a start off Home, which the Home timing mark must not report.
  const [released, setReleased] = useState<GateRelease | 'ungated' | null>(
    null
  );

  // Latched so leaving and re-entering Home never unmounts a publisher that already started.
  if (!gated && !released) setReleased(onHome ? 'signal' : 'ungated');

  const releaseByFallback = useEffectEvent(() =>
    setReleased((current) => current ?? (onHome ? 'fallback' : 'ungated'))
  );

  useEffect(() => {
    if (!gated) return;
    const timer = setTimeout(releaseByFallback, HYDRATION_FALLBACK_MS);
    return () => clearTimeout(timer);
  }, [gated]);

  useEffect(() => {
    if (!released || released === 'ungated') return;
    if (typeof performance.mark !== 'function') return;
    performance.mark('fynfo:publisher-release', { detail: released });
  }, [released]);

  if (gated && !released) return null;
  return <SummaryPublisher userId={userId} />;
}

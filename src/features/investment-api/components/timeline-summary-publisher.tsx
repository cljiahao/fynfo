'use client';

import { PAGE_ROUTES } from '@/lib/constants/routes';
import { usePageHydrated } from '@/lib/page-hydration';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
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
 * Longest the publisher waits for Home's prefetched payload; a page segment that never arrives
 * must not starve the summary. Long enough to outlast a cold start, because releasing early
 * fetches again what is about to hydrate.
 */
const HYDRATION_FALLBACK_MS = 10_000;

/** How the Home gate opened, so a timing capture can tell the two apart. */
type GateRelease = 'signal' | 'fallback';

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
  // 'ungated' covers starting or moving off Home, where there is no gate to report on.
  const [released, setReleased] = useState<GateRelease | 'ungated' | null>(
    null
  );

  // Latched so leaving and re-entering Home never unmounts a publisher that already started.
  if (!gated && !released) setReleased(onHome ? 'signal' : 'ungated');

  useEffect(() => {
    if (!gated) return;
    const timer = setTimeout(
      () => setReleased((current) => current ?? 'fallback'),
      HYDRATION_FALLBACK_MS
    );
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

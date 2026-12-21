'use client';

import { PAGE_ROUTES } from '@/lib/constants/routes';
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
 * Renders nothing; mounted once inside the unlocked dashboard so the summary stays fresh.
 * Its reads are serialised behind every other server action, so on Home they wait until Home
 * has painted instead of queueing ahead of what the user is looking at.
 */
export function TimelineSummaryPublisher({ userId }: { userId: string }) {
  const onHome = usePathname() === PAGE_ROUTES.DASHBOARD;
  const painted = useAfterFirstPaint();
  if (onHome && !painted) return null;
  return <SummaryPublisher userId={userId} />;
}

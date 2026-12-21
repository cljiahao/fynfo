'use client';

import { Button } from '@/components/ui/button';
import { PAGE_ROUTES } from '@/lib/constants/routes';
import Link from 'next/link';
import { useSyncExternalStore } from 'react';
import { readCaptureQueue } from '../lib/capture-queue';

function subscribe(onChange: () => void) {
  window.addEventListener('storage', onChange);
  return () => window.removeEventListener('storage', onChange);
}

const queueSize = () => readCaptureQueue().length;
const serverQueueSize = () => 0;

/** Renders only when captures wait on this device; the queue lives in browser storage, so the server snapshot is empty. */
export function CaptureQueueBanner() {
  const count = useSyncExternalStore(subscribe, queueSize, serverQueueSize);
  if (count === 0) return null;
  return (
    <section
      aria-label="Captured expenses waiting"
      className="bg-card flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4"
    >
      <p className="text-sm">
        {count === 1
          ? '1 captured expense is waiting to be saved.'
          : `${count} captured expenses are waiting to be saved.`}
      </p>
      <Button asChild variant="outline" size="sm">
        <Link href={PAGE_ROUTES.EXPENSE_CAPTURE}>
          Review captured ({count})
        </Link>
      </Button>
    </section>
  );
}

'use client';

import { Button } from '@/components/ui/button';
import { APPLE_PAY_SETUP_HREF } from '@/lib/constants/routes';
import { X } from 'lucide-react';
import Link from 'next/link';
import { createContext, useContext, type ReactNode } from 'react';
import { useCaptureInbox } from '../hooks/use-capture-inbox';
import { useUnseenTaps } from '../hooks/use-unseen-taps';

type CaptureInboxState = ReturnType<typeof useCaptureInbox> & {
  unseenCount: number;
  markSeen: () => void;
};

const CaptureInboxContext = createContext<CaptureInboxState | null>(null);

export function useCaptureInboxState(): CaptureInboxState {
  const state = useContext(CaptureInboxContext);
  if (!state) throw new Error('CaptureInboxProvider is missing');
  return state;
}

/**
 * Files pending taps once per page load, whether or not the bell is opened, and shares what
 * needs the owner with the bell and the page warning.
 */
export function CaptureInboxProvider({
  userId,
  children,
}: {
  userId: string;
  children: ReactNode;
}) {
  const { unseen, add, markSeen } = useUnseenTaps(userId);
  const inbox = useCaptureInbox(add);
  return (
    <CaptureInboxContext.Provider
      value={{ ...inbox, unseenCount: unseen.length, markSeen }}
    >
      {/* Always mounted: a live region added together with its text is often not read.
          aria-live keeps it audible while the open panel hides the rest of the page. */}
      <p role="status" aria-live="polite" className="sr-only">
        {inbox.notice}
      </p>
      {children}
    </CaptureInboxContext.Provider>
  );
}

/** A security warning, so it stays on the page instead of waiting behind the bell. */
export function CaptureResetWarning() {
  const { wasReset, dismissReset } = useCaptureInboxState();
  if (!wasReset) return null;
  return (
    <div className="mx-auto w-full px-4 pt-4 sm:px-6">
      <div className="bg-card flex items-center justify-between gap-2 rounded-xl border py-1 pr-1 pl-4">
        <p role="alert" className="py-1 text-sm">
          Background capture was reset for your safety. Create a new key in{' '}
          <Link href={APPLE_PAY_SETUP_HREF} className="underline">
            Apple Pay setup
          </Link>{' '}
          and paste it into your Shortcut.
        </p>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-11 shrink-0"
          aria-label="Close warning"
          onClick={dismissReset}
        >
          <X className="size-4" aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}

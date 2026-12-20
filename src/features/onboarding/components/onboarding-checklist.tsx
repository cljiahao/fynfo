'use client';

import { Button } from '@/components/ui/button';
import { SectionHeader } from '@/components/widgets';
import { loadLocal, saveLocal } from '@/lib/utils/local-store';
import { Check, Circle } from 'lucide-react';
import Link from 'next/link';
import { useSyncExternalStore } from 'react';

const DISMISSED_KEY = 'fynfo-onboarding-dismissed';
const DISMISSED_EVENT = 'fynfo-onboarding-dismissed';

export type OnboardingItem = {
  id: string;
  label: string;
  href: string;
  done: boolean;
};

function subscribe(callback: () => void) {
  window.addEventListener(DISMISSED_EVENT, callback);
  window.addEventListener('storage', callback);
  return () => {
    window.removeEventListener(DISMISSED_EVENT, callback);
    window.removeEventListener('storage', callback);
  };
}

function isDismissed() {
  return loadLocal<boolean>(DISMISSED_KEY, false);
}

/**
 * Client component because dismissal lives in localStorage. The server
 * snapshot reports "dismissed" so a returning user never sees the card flash
 * before hydration; completion comes from the caller, derived from real data.
 */
export function OnboardingChecklist({ items }: { items: OnboardingItem[] }) {
  const dismissed = useSyncExternalStore(subscribe, isDismissed, () => true);
  if (dismissed || items.every((item) => item.done)) return null;

  const doneCount = items.filter((item) => item.done).length;

  return (
    <section
      aria-labelledby="onboarding-title"
      className="border-border space-y-3 rounded-xl border p-5"
    >
      <SectionHeader
        id="onboarding-title"
        title="Get started"
        description={`${doneCount} of ${items.length} done`}
      />
      <ul className="space-y-2">
        {items.map((item) => (
          <li key={item.id} className="flex items-center gap-2 text-sm">
            {item.done ? (
              <Check className="text-muted-foreground size-4" aria-hidden />
            ) : (
              <Circle className="text-muted-foreground size-4" aria-hidden />
            )}
            {item.done ? (
              <span className="text-muted-foreground line-through">
                {item.label}
                <span className="sr-only"> (done)</span>
              </span>
            ) : (
              <Link href={item.href} className="underline underline-offset-4">
                {item.label}
              </Link>
            )}
          </li>
        ))}
      </ul>
      <Button
        variant="ghost"
        onClick={() => {
          saveLocal(DISMISSED_KEY, true);
          window.dispatchEvent(new Event(DISMISSED_EVENT));
        }}
      >
        Dismiss
      </Button>
    </section>
  );
}

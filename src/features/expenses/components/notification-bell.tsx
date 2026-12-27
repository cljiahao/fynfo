'use client';

import { Button } from '@/components/ui/button';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { Bell } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useCaptureInboxState } from './capture-inbox';
import { NotificationPanel } from './notification-panel';

export function NotificationBell() {
  const { held, unseen, markSeen } = useCaptureInboxState();
  const unseenCount = unseen.length;
  const pathname = usePathname();
  const [openOn, setOpenOn] = useState<string | null>(null);
  // Set when a row is pressed, so closing leaves focus to the page it opens.
  const leaving = useRef(false);
  // Navigating by any other route closes the panel for good.
  if (openOn !== null && openOn !== pathname) setOpenOn(null);
  const open = openOn === pathname;
  const count = held.length + unseenCount;
  // Opening marks the ids seen before the panel has even mounted, so they are kept here.
  const [counted, setCounted] = useState<readonly string[]>([]);
  if (open && unseen.some((id) => !counted.includes(id)))
    setCounted([...new Set([...counted, ...unseen])]);

  // Also covers a tap saved while the panel is open.
  useEffect(() => {
    if (open && unseen.length > 0) markSeen(unseen);
  }, [open, unseen, markSeen]);

  return (
    <Popover
      modal
      open={open}
      onOpenChange={(next) => {
        if (next) {
          leaving.current = false;
          setCounted(unseen);
        }
        setOpenOn(next ? pathname : null);
      }}
    >
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="relative size-11"
          aria-label={
            count > 0 ? `Notifications, ${count} new` : 'Notifications'
          }
        >
          <Bell className="size-5" aria-hidden="true" />
          {count > 0 && (
            <span
              aria-hidden="true"
              className="bg-destructive absolute top-1 right-0.5 min-w-4 rounded-full px-1 text-[0.625rem] leading-4 font-semibold text-white"
            >
              {count > 99 ? '99+' : count}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        collisionPadding={16}
        aria-label="Notifications"
        className="max-h-[min(32rem,var(--radix-popover-content-available-height))] w-[calc(100vw-2rem)] max-w-sm overflow-y-auto p-0"
        // The first control would be a held tap's Add, one keypress from saving it.
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.target as HTMLElement).querySelector('h2')?.focus();
        }}
        onCloseAutoFocus={(event) => {
          if (leaving.current) event.preventDefault();
        }}
      >
        <NotificationPanel
          counted={counted}
          onOpenRow={() => {
            leaving.current = true;
            setOpenOn(null);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

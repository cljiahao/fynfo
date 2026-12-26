'use client';

import { useCallback, useEffect, useRef } from 'react';

/**
 * These dialogs open without a Radix trigger, so Radix has nothing to focus on
 * close. Call the returned function as the dialog opens.
 */
export function useReturnFocus(open: boolean) {
  const opener = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (open) return;
    opener.current?.focus();
    opener.current = null;
  }, [open]);

  return useCallback(() => {
    const active = document.activeElement;
    opener.current = active instanceof HTMLElement ? active : null;
  }, []);
}

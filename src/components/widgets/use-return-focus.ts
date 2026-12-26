'use client';

import { useRef } from 'react';

/**
 * Focuses a control. A control inside a table keeps being watched: if its row
 * goes, focus moves to that table instead of the page body. Returns a function
 * that does this, so the table is recorded while the control is still in it.
 */
export function returnFocusTo(control: HTMLElement): () => boolean {
  const frame = control.closest<HTMLElement>('[data-slot="table-frame"]');
  // The last row takes the whole table with it.
  const region = frame?.parentElement?.closest<HTMLElement>('section, main');

  function focusTable() {
    const target = frame?.isConnected ? frame : region;
    if (!target?.isConnected) return false;
    if (!target.hasAttribute('tabindex')) target.tabIndex = -1;
    target.focus();
    return true;
  }

  return () => {
    if (control.isConnected) control.focus();
    if (document.activeElement !== control) return focusTable();
    if (!frame) return true;

    const observer = new MutationObserver(() => {
      if (control.isConnected) return;
      stop();
      if (document.activeElement === document.body) focusTable();
    });
    function stop() {
      observer.disconnect();
      document.removeEventListener('focusin', leave);
    }
    function leave(event: FocusEvent) {
      if (event.target !== control) stop();
    }
    observer.observe(document.body, { childList: true, subtree: true });
    document.addEventListener('focusin', leave);
    return true;
  };
}

/**
 * For a dialog opened without a Radix trigger, which Radix cannot return focus
 * from. Spread the result onto `DialogContent`.
 */
export function useReturnFocus() {
  const restore = useRef<(() => boolean) | null>(null);
  return {
    onOpenAutoFocus: () => {
      const active = document.activeElement;
      restore.current =
        active instanceof HTMLElement && active !== document.body
          ? returnFocusTo(active)
          : null;
    },
    onCloseAutoFocus: (event: Event) => {
      if (restore.current?.()) event.preventDefault();
    },
  };
}

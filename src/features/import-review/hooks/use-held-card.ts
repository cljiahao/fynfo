import { useEffect, useRef, useState } from 'react';
import type { HeldCard } from '../lib/review-items';

/** Keeps the card with focus where it is. A move waits for a pointer press to
 * finish, or the content would shift under it and the click would miss. */
export function useHeldCard() {
  // The card a press is leaving stays held beside the one it enters.
  const [held, setHeld] = useState<HeldCard[]>([]);
  const focused = useRef<string | null>(null);
  const pressing = useRef(false);
  const releasing = useRef<number | undefined>(undefined);
  function keepFocusedOnly() {
    setHeld((current) => {
      const next = current.filter((card) => card.rowId === focused.current);
      return next.length === current.length ? current : next;
    });
  }
  useEffect(() => {
    function start() {
      window.clearTimeout(releasing.current);
      pressing.current = true;
    }
    function end() {
      if (!pressing.current) return;
      pressing.current = false;
      // The click follows pointerup in the same task.
      releasing.current = window.setTimeout(keepFocusedOnly);
    }
    document.addEventListener('pointerdown', start, true);
    document.addEventListener('pointerup', end, true);
    document.addEventListener('pointercancel', end, true);
    return () => {
      window.clearTimeout(releasing.current);
      document.removeEventListener('pointerdown', start, true);
      document.removeEventListener('pointerup', end, true);
      document.removeEventListener('pointercancel', end, true);
    };
  }, []);

  return {
    held,
    hold(next: HeldCard) {
      window.clearTimeout(releasing.current);
      focused.current = next.rowId;
      setHeld((current) => {
        const kept = current.find((card) => card.rowId === next.rowId);
        if (pressing.current) return kept ? current : [...current, next];
        return kept && current.length === 1 ? current : [kept ?? next];
      });
    },
    /** Deferred, because focus moving within the card, or into a menu it opens,
     * blurs one control before it focuses the next. */
    releaseSoon() {
      focused.current = null;
      if (pressing.current) return;
      window.clearTimeout(releasing.current);
      releasing.current = window.setTimeout(keepFocusedOnly);
    },
    release() {
      window.clearTimeout(releasing.current);
      focused.current = null;
      setHeld([]);
    },
  };
}

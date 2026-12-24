import { useEffect, useRef, useState } from 'react';
import type { HeldCard } from '../lib/review-items';

export function useHeldCard() {
  const [held, setHeld] = useState<HeldCard | null>(null);
  const releasing = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(releasing.current), []);

  return {
    held,
    hold(next: HeldCard) {
      window.clearTimeout(releasing.current);
      setHeld((current) => (current?.rowId === next.rowId ? current : next));
    },
    /** Deferred, because focus moving within the card, or into a menu it opens,
     * blurs one control before it focuses the next. */
    releaseSoon() {
      window.clearTimeout(releasing.current);
      releasing.current = window.setTimeout(() => setHeld(null));
    },
    release() {
      window.clearTimeout(releasing.current);
      setHeld(null);
    },
  };
}

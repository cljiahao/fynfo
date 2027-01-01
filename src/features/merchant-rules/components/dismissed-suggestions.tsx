'use client';

import { Button } from '@/components/ui/button';
import { useAmountVisibility } from '@/features/privacy';
import { cn } from '@/lib/utils';
import { ChevronRight } from 'lucide-react';
import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from 'react';
import type { useMerchantRulebook } from '../hooks/use-merchant-rulebook';

const NONE: string[] = [];

/** The suggestions the owner turned down, each of which can be brought back. */
export function DismissedSuggestions({
  rulebook,
  fallbackRef,
}: {
  rulebook: ReturnType<typeof useMerchantRulebook>;
  /** Takes focus once nothing is left to restore. */
  fallbackRef: RefObject<HTMLElement | null>;
}) {
  const { hidden } = useAmountVisibility();
  const listId = useId();
  const [open, setOpen] = useState(false);
  // How many were left by the last restore; any other count outdates it.
  const [left, setLeft] = useState<number | null>(null);
  const [focus, setFocus] = useState<{ at: number } | null>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const saving = useRef(false);
  // From the book, which stays in place while a save is running.
  const texts = rulebook.book?.payload.dismissed ?? NONE;

  // The pressed button is disabled or gone by now.
  useLayoutEffect(() => {
    if (!focus) return;
    const buttons = listRef.current?.querySelectorAll('button');
    (buttons?.[focus.at] ?? toggleRef.current ?? fallbackRef.current)?.focus();
  }, [focus, fallbackRef]);

  async function restore(at: number) {
    if (saving.current || !rulebook.canEdit) return;
    saving.current = true;
    setLeft(null);
    const next = texts.filter((_, i) => i !== at);
    // The hook reports a conflict or an unconfirmed save in the list below.
    const saved = await rulebook.save(rulebook.rules, next);
    saving.current = false;
    if (saved) setLeft(next.length);
    setFocus({ at: saved ? at : -1 });
  }

  if (hidden || !rulebook.book || (texts.length === 0 && left === null))
    return null;
  const restored = left === texts.length;

  return (
    <>
      <p role="status" className={restored ? 'text-sm' : 'sr-only'}>
        {restored && 'Restored. It is suggested again if it still qualifies.'}
      </p>
      {texts.length > 0 && (
        <div className="space-y-2">
          <Button
            ref={toggleRef}
            type="button"
            variant="ghost"
            className="min-h-11"
            aria-expanded={open}
            aria-controls={open ? listId : undefined}
            onClick={() => setOpen(!open)}
          >
            <ChevronRight
              aria-hidden
              className={cn('size-4', open && 'rotate-90')}
            />
            Dismissed suggestions ({texts.length})
          </Button>
          {open && (
            <ul ref={listRef} id={listId} className="divide-y">
              {texts.map((text, at) => (
                <li
                  key={text}
                  className="flex items-center justify-between gap-2 py-1 text-sm"
                >
                  <span className="min-w-0 break-words">{text}</span>
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11"
                    aria-label={`Restore: ${text}`}
                    disabled={!rulebook.canEdit}
                    onClick={() => void restore(at)}
                  >
                    Restore
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </>
  );
}

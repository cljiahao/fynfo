'use client';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useEffect, useId, useState, type ReactNode } from 'react';

/**
 * Mounts a panel only once its tab is first shown, so hidden tabs never run
 * their queries or measure charts at 0x0 on page load. Visited panels stay
 * mounted (hidden) so switching tasks never discards an unsaved form.
 */
export function PageViews({
  label,
  views,
  value,
  onValueChange,
  action,
}: {
  value?: string;
  onValueChange?: (value: string) => void;
  label: string;
  views: { id: string; label: string; content: ReactNode }[];
  /**
   * Sits at the right end of the tab row. Pass `null`, not `undefined`, on a
   * view without one so the tab buttons are not remounted and keep focus.
   */
  action?: ReactNode;
}) {
  const [internalSelected, setSelected] = useState(views[0]?.id);
  const selected = value ?? internalSelected;
  const [visited, setVisited] = useState<ReadonlySet<string | undefined>>(
    () => new Set([selected])
  );
  // Adjusting state during render lets a controlled value change mount the
  // panel in the same pass instead of flashing an empty shell first.
  if (!visited.has(selected)) setVisited(new Set(visited).add(selected));
  const id = useId();
  useEffect(() => {
    document
      .getElementById(`${id}-${selected}-button`)
      ?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [id, selected]);
  const tabs = (
    <div
      role="group"
      aria-label={label}
      className={cn(
        'no-scrollbar flex flex-nowrap gap-1 overflow-x-auto px-1 pt-1 pb-3',
        action === undefined ? 'border-b' : 'min-w-0 flex-1'
      )}
    >
      {views.map((view) => (
        <Button
          key={view.id}
          id={`${id}-${view.id}-button`}
          type="button"
          className="shrink-0 whitespace-nowrap"
          variant={selected === view.id ? 'secondary' : 'ghost'}
          aria-pressed={selected === view.id}
          aria-controls={`${id}-${view.id}`}
          onClick={() => {
            setSelected(view.id);
            onValueChange?.(view.id);
          }}
        >
          {view.label}
        </Button>
      ))}
    </div>
  );
  return (
    <div className="space-y-6">
      {action === undefined ? (
        tabs
      ) : (
        <div className="flex items-start gap-2 border-b">
          {tabs}
          <div className="shrink-0 px-1 pt-1 pb-3">{action}</div>
        </div>
      )}
      {views.map((view) => (
        <section
          key={view.id}
          id={`${id}-${view.id}`}
          aria-labelledby={`${id}-${view.id}-button`}
          hidden={selected !== view.id}
          className="space-y-6"
        >
          {(visited.has(view.id) || selected === view.id) && view.content}
        </section>
      ))}
    </div>
  );
}

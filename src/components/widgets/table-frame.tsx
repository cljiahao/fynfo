import { cn } from '@/lib/utils/index';
import type { ReactNode } from 'react';

interface TableFrameProps {
  title?: string;
  note?: ReactNode;
  action?: ReactNode;
  footer?: ReactNode;
  /** No border of its own, for a table already inside a bordered accordion. */
  flush?: boolean;
  className?: string;
  children: ReactNode;
}

export function TableFrame({
  title,
  note,
  action,
  footer,
  flush = false,
  className,
  children,
}: TableFrameProps) {
  return (
    <div
      data-slot="table-frame"
      className={cn('flex min-w-0 flex-col gap-2', className)}
    >
      {(title || note || action) && (
        <div className="flex flex-wrap items-end justify-between gap-2">
          {(title || note) && (
            <div className="min-w-0">
              {title && (
                <h3 className="text-sm font-semibold break-words">{title}</h3>
              )}
              {note && <p className="text-muted-foreground text-xs">{note}</p>}
            </div>
          )}
          {action && (
            <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
              {action}
            </div>
          )}
        </div>
      )}
      <div
        data-slot="table-frame-box"
        className={cn('overflow-hidden', !flush && 'rounded-lg border')}
      >
        {children}
      </div>
      {footer}
    </div>
  );
}

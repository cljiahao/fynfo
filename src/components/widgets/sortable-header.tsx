'use client';

import { TableHead } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';

export type SortDirection = 'asc' | 'desc';

interface SortableHeaderProps<K extends string> {
  label: string;
  sortKey: K;
  activeKey: K;
  direction: SortDirection;
  onSort: (key: K) => void;
  /** Match the column: left for text and dates, right for numbers. */
  align?: 'left' | 'right';
  className?: string;
}

export function SortableHeader<K extends string>({
  label,
  sortKey,
  activeKey,
  direction,
  onSort,
  align = 'left',
  className,
}: SortableHeaderProps<K>) {
  const active = activeKey === sortKey;
  const Icon = !active
    ? ArrowUpDown
    : direction === 'asc'
      ? ArrowUp
      : ArrowDown;
  return (
    <TableHead
      aria-sort={
        !active ? 'none' : direction === 'asc' ? 'ascending' : 'descending'
      }
      className={cn(align === 'right' && 'text-right', className)}
    >
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        className={cn(
          'focus-visible:ring-ring/50 hover:text-foreground inline-flex cursor-pointer items-center gap-1 rounded-sm font-medium outline-none select-none focus-visible:ring-[3px] pointer-coarse:min-h-11 pointer-coarse:min-w-11',
          // Reversed so the label, not the arrow, ends where the figures do.
          align === 'right' && 'flex-row-reverse'
        )}
      >
        {label}
        <Icon aria-hidden className={cn('size-3', !active && 'opacity-30')} />
      </button>
    </TableHead>
  );
}

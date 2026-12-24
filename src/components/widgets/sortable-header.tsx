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
  className?: string;
}

export function SortableHeader<K extends string>({
  label,
  sortKey,
  activeKey,
  direction,
  onSort,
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
      className={cn(
        'text-foreground h-auto px-2 py-3 text-center font-semibold',
        className
      )}
    >
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        className="focus-visible:ring-ring/50 hover:text-foreground/80 inline-flex cursor-pointer items-center justify-center gap-1 rounded-sm font-semibold outline-none select-none focus-visible:ring-[3px]"
      >
        {label}
        <Icon aria-hidden className={cn('size-3', !active && 'opacity-30')} />
      </button>
    </TableHead>
  );
}

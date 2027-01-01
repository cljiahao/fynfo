'use client';

import { Button } from '@/components/ui/button';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { Info } from 'lucide-react';
import { RuleLimitsText } from './rule-limits-text';

export function RuleLimitsInfo({ className }: { className?: string }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="icon"
          className={cn('size-9 shrink-0', className)}
          aria-label="Rule matching and limits"
        >
          <Info className="size-4" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="text-sm">
        <RuleLimitsText />
      </PopoverContent>
    </Popover>
  );
}

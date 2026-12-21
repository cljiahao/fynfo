'use client';

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { lastSingaporeMonth } from '../lib/last-month';
import { MonthlyReview } from './monthly-review';

export function ReviewMonthSheet({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto p-4 sm:max-w-2xl">
        <SheetHeader>
          <SheetTitle>Monthly review</SheetTitle>
          <SheetDescription>
            Pick a month to compare against your records.
          </SheetDescription>
        </SheetHeader>
        <MonthlyReview initialMonth={lastSingaporeMonth()} />
      </SheetContent>
    </Sheet>
  );
}

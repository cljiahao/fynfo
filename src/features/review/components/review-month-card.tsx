'use client';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { format } from 'date-fns/format';
import { subMonths } from 'date-fns/subMonths';
import { useState } from 'react';
import { MonthlyReview } from './monthly-review';

export function ReviewMonthCard({
  defaultOpen = false,
}: {
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const lastMonth = format(subMonths(new Date(), 1), 'yyyy-MM');

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Review last month</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-muted-foreground text-sm">
            Income, spending and asset change for any month, from your existing
            records.
          </p>
          <Button variant="outline" onClick={() => setOpen(true)}>
            Open review
          </Button>
        </CardContent>
      </Card>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent className="w-full overflow-y-auto p-4 sm:max-w-2xl">
          <SheetHeader>
            <SheetTitle>Monthly review</SheetTitle>
            <SheetDescription>
              Pick a month to compare against your records.
            </SheetDescription>
          </SheetHeader>
          <MonthlyReview initialMonth={lastMonth} />
        </SheetContent>
      </Sheet>
    </>
  );
}

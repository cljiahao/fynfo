'use client';

import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  HouseholdSetup,
  MemberNameCard,
  useHousehold,
} from '@/features/household';
import { PAGE_ROUTES } from '@/lib/constants/routes';
import Link from 'next/link';

export function HouseholdSection() {
  const household = useHousehold();

  if (household.isPending) {
    return (
      <p className="text-muted-foreground text-sm">Loading household...</p>
    );
  }
  if (!household.data) return <HouseholdSetup />;

  return (
    <div className="space-y-4">
      <MemberNameCard />
      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-3 pt-6">
          <p className="text-muted-foreground text-sm">
            Goals, spending and invites live on the Household page.
          </p>
          <Button asChild variant="outline" size="sm">
            <Link href={PAGE_ROUTES.HOUSEHOLD}>Open Household</Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}

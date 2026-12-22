'use client';

import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { MemberNameCard, useHousehold } from '@/features/household';
import { ExportDataCard, ProfileForm } from '@/features/profile';
import { PAGE_ROUTES } from '@/lib/constants/routes';
import Link from 'next/link';

function DisplayNameCard({ accountName }: { accountName: string | null }) {
  const household = useHousehold();
  const unlocked = Boolean(household.data && !household.data.locked);

  // The household name is sealed under K_h, so it is only editable while the
  // household is unlocked; otherwise the account name is all we can show.
  if (unlocked) return <MemberNameCard />;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Display name</CardTitle>
        <CardDescription>
          Your account name. Unlock your household to change how other members
          see you.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <p className="text-sm font-medium">{accountName ?? 'Not set'}</p>
      </CardContent>
    </Card>
  );
}

function HouseholdRow() {
  const household = useHousehold();
  const hasHousehold = Boolean(household.data);

  // Until the query settles, no data is indistinguishable from no household.
  if (household.isPending || household.isError) return null;

  return (
    <Card>
      <CardContent className="flex flex-wrap items-center justify-between gap-3 pt-6">
        <div className="space-y-0.5">
          <p className="text-sm font-medium">Household</p>
          <p className="text-muted-foreground text-sm">
            {hasHousehold
              ? 'Goals, spending and invites live on the Household page.'
              : 'Share goals and spending with up to four people.'}
          </p>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link href={PAGE_ROUTES.HOUSEHOLD}>
            {hasHousehold ? 'Open Household' : 'Set up household'}
          </Link>
        </Button>
      </CardContent>
    </Card>
  );
}

export function ProfileSection({
  accountName,
}: {
  accountName: string | null;
}) {
  return (
    <div className="space-y-4">
      <DisplayNameCard accountName={accountName} />
      <ProfileForm />
      <HouseholdRow />
    </div>
  );
}

export function DataSection() {
  return <ExportDataCard />;
}

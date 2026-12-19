'use client';

import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useAmountVisibility } from '@/features/privacy';
import { useProfile } from '@/features/profile';
import {
  TaxReliefsDialog,
  useSalaryRecords,
  useSalaryYtdStats,
} from '@/features/salary';
import { PAGE_ROUTES } from '@/lib/constants/routes';
import Link from 'next/link';
import { useState } from 'react';

const NO_RECORDS: never[] = [];

export function TaxReliefsSection() {
  const { hidden, canReveal } = useAmountVisibility();
  const [open, setOpen] = useState(false);
  const profile = useProfile();
  const records = useSalaryRecords();
  const stats = useSalaryYtdStats(records.data ?? NO_RECORDS, profile);

  return (
    <Card>
      <CardContent className="space-y-3 pt-6 text-sm">
        <p className="text-muted-foreground">
          Reliefs and deductions feed your tax estimate on the Salary page.
        </p>
        {stats.profileState === 'loading' ||
        (stats.profileState === 'ready' && stats.reliefState === 'loading') ? (
          <p className="text-muted-foreground">Loading your tax profile...</p>
        ) : stats.profileState === 'error' ||
          (stats.profileState === 'ready' && stats.reliefState === 'error') ? (
          <p role="alert" className="text-destructive">
            Could not load your tax profile.
          </p>
        ) : stats.profileState === 'incomplete' ? (
          <p>
            Complete your profile first.{' '}
            <Link
              href={`${PAGE_ROUTES.SETTINGS}?section=profile`}
              className="text-primary font-medium underline-offset-4 hover:underline"
            >
              Go to Profile
            </Link>
          </p>
        ) : (
          <>
            {hidden && (
              <p className="text-muted-foreground">
                Show amounts before editing tax reliefs.
              </p>
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                if (canReveal()) setOpen(true);
              }}
            >
              Edit tax reliefs
            </Button>
            <TaxReliefsDialog
              open={open}
              onOpenChange={setOpen}
              earnedIncomeRelief={stats.estSummary?.earnedIncomeRelief ?? 0}
              nsmanRelief={stats.estSummary?.nsmanRelief ?? 0}
              isNonResident={
                stats.estSummary?.isNonResident ??
                stats.taxProfile.residencyStatus === 'non_resident'
              }
            />
          </>
        )}
      </CardContent>
    </Card>
  );
}

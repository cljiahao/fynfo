'use client';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useAmountVisibility } from '@/features/privacy';
import { PAGE_ROUTES } from '@/lib/constants/routes';
import { formatSGD } from '@/lib/utils/currency';
import Link from 'next/link';
import { useState } from 'react';
import {
  useSalaryYtdStats,
  type ProfileSource,
} from '../hooks/use-salary-ytd-stats';
import type { SalaryData } from '../types';
import { TaxReliefsDialog } from './tax-reliefs-dialog';

function ReliefLine({ label, amount }: { label: string; amount: number }) {
  const { hidden, mask } = useAmountVisibility();
  // Variant and count suffixes can reveal what a relief is for, so hidden mode keeps the base name only.
  const shownLabel = hidden
    ? label.split(' — ')[0].replace(/\s*\(×\d+\)$/, '')
    : label;
  return (
    <li className="flex-between py-1.5 text-sm">
      <span>{shownLabel}</span>
      <span className="font-medium">{mask(formatSGD(amount))}</span>
    </li>
  );
}

export function TaxReliefsList({
  records,
  profile,
}: {
  records: SalaryData[];
  profile: ProfileSource;
}) {
  const { hidden, canReveal } = useAmountVisibility();
  const [open, setOpen] = useState(false);
  const stats = useSalaryYtdStats(records, profile);
  const ready = stats.profileState === 'ready';
  const reliefsReady = ready && stats.reliefState === 'ready';
  const isNonResident =
    stats.estSummary?.isNonResident ??
    stats.taxProfile.residencyStatus === 'non_resident';

  return (
    <Card>
      <CardHeader>
        <CardTitle>Tax reliefs</CardTitle>
        <p className="text-muted-foreground text-sm">
          Deductions that feed your tax estimate.
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        {stats.profileState === 'loading' ||
        (ready && stats.reliefState === 'loading') ? (
          <p role="status" className="text-muted-foreground text-sm">
            Loading your tax profile…
          </p>
        ) : stats.profileState === 'error' ||
          (ready && stats.reliefState === 'error') ? (
          <div className="space-y-3">
            <p role="alert" className="text-destructive text-sm">
              Could not load your tax profile.
            </p>
            <Button
              variant="outline"
              size="sm"
              onClick={
                stats.profileState === 'error'
                  ? stats.retryProfile
                  : stats.retryReliefs
              }
            >
              Retry
            </Button>
          </div>
        ) : stats.profileState === 'incomplete' ? (
          <p className="text-sm">
            Complete your profile first.{' '}
            <Link
              href={`${PAGE_ROUTES.SETTINGS}?section=profile`}
              className="text-primary font-medium underline-offset-4 hover:underline"
            >
              Go to Profile
            </Link>
          </p>
        ) : reliefsReady ? (
          <>
            {isNonResident ? (
              <p className="text-muted-foreground text-sm">
                Non-resident employment has no personal reliefs.
              </p>
            ) : (
              <ul className="divide-y">
                <ReliefLine
                  label="Earned Income Relief"
                  amount={stats.estSummary?.earnedIncomeRelief ?? 0}
                />
                {(stats.estSummary?.nsmanRelief ?? 0) > 0 && (
                  <ReliefLine
                    label="NSMan Relief"
                    amount={stats.estSummary?.nsmanRelief ?? 0}
                  />
                )}
                {stats.reliefItems.map((item) => (
                  <ReliefLine
                    key={item.label}
                    label={item.label}
                    amount={item.amount}
                  />
                ))}
              </ul>
            )}
            {!isNonResident && stats.reliefItems.length === 0 && (
              <p className="text-muted-foreground text-sm">
                No other reliefs added yet.
              </p>
            )}
            {hidden && (
              <p className="text-muted-foreground text-sm">
                Show amounts before editing tax reliefs.
              </p>
            )}
            {!isNonResident && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  if (canReveal()) setOpen(true);
                }}
              >
                Edit tax reliefs
              </Button>
            )}
            <TaxReliefsDialog
              open={open}
              onOpenChange={setOpen}
              earnedIncomeRelief={stats.estSummary?.earnedIncomeRelief ?? 0}
              nsmanRelief={stats.estSummary?.nsmanRelief ?? 0}
              isNonResident={isNonResident}
            />
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}

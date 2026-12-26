'use client';

import { useAmountVisibility } from '@/features/privacy';

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { PAGE_ROUTES } from '@/lib/constants/routes';
import { formatSGD } from '@/lib/utils/currency';
import { Pencil } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import {
  useSalaryYtdStats,
  type ProfileSource,
} from '../hooks/use-salary-ytd-stats';
import { computeAutoReliefs, type TaxSummary } from '../lib/tax-cpf';
import type { SalaryData } from '../types';
import { TaxReliefsDialog } from './tax-reliefs-dialog';

export interface ReliefItem {
  label: string;
  amount: number;
}

interface SalarySummaryProps {
  records: SalaryData[];
  profile: ProfileSource;
  /** Supplied by the page, like the profile, to keep the profile feature out. */
  onSaveNsman: (isNsman: boolean) => Promise<unknown>;
}

function Row({
  label,
  value,
  variant = 'default',
  indent = false,
}: {
  label: string;
  value: string;
  variant?: 'default' | 'muted' | 'negative' | 'positive' | 'bold';
  indent?: boolean;
}) {
  const { hidden, mask } = useAmountVisibility();
  const valueClass = {
    default: 'font-medium',
    muted: 'text-muted-foreground',
    negative: 'text-loss font-medium',
    positive: 'text-gain font-bold',
    bold: 'font-bold text-lg',
  }[variant];

  return (
    <div className="flex-between py-1">
      <span className={`${indent ? 'text-muted-foreground pl-3' : ''} text-sm`}>
        {hidden
          ? label.split(' — ')[0].replace(/\s*\([^)]*×[^)]*\)$/, '')
          : label}
      </span>
      <span className={`text-sm ${valueClass}`}>
        {value === 'No personal reliefs' ? value : mask(value)}
      </span>
    </div>
  );
}

function SummaryColumn({
  title,
  subtitle,
  summary,
  reliefItems,
  onEditReliefs,
  months = 12,
  incomeLabel = 'Projected annual gross',
  breakdown,
}: {
  title: string;
  subtitle: string;
  summary: TaxSummary;
  reliefItems: ReliefItem[];
  months?: number;
  incomeLabel?: string;
  breakdown: { recurring: number; bonus: number; oneTime: number };
  /** Present on the one column that carries the edit control. */
  onEditReliefs?: () => void;
}) {
  const { mask } = useAmountVisibility();
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <p className="text-muted-foreground text-sm">{subtitle}</p>
      </CardHeader>
      <CardContent className="space-y-1">
        <p className="text-muted-foreground pb-1 text-sm font-medium">Income</p>
        <Row
          label={incomeLabel}
          value={formatSGD(summary.grossAnnual)}
          variant="bold"
          indent
        />
        <Row
          label="Recurring salary"
          value={formatSGD(breakdown.recurring)}
          variant="muted"
          indent
        />
        {breakdown.bonus > 0 && (
          <Row
            label="Bonus"
            value={formatSGD(breakdown.bonus)}
            variant="muted"
            indent
          />
        )}
        {breakdown.oneTime > 0 && (
          <Row
            label="One-time income"
            value={formatSGD(breakdown.oneTime)}
            variant="muted"
            indent
          />
        )}

        <Separator className="my-2" />

        <p className="text-muted-foreground pb-1 text-sm font-medium">
          Deductions
        </p>
        <Row
          label="CPF (assumed full rates)"
          value={`-${formatSGD(summary.totalCpf)}`}
          variant="negative"
          indent
        />

        <Separator className="my-2" />

        <p className="text-muted-foreground pb-1 text-sm font-medium">Tax</p>
        <Accordion type="single" collapsible>
          <AccordionItem value="tax-reliefs" className="border-none">
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <AccordionTrigger className="justify-start gap-1 p-0 hover:no-underline">
                  <span className="text-muted-foreground text-xs">
                    Relief breakdown
                  </span>
                </AccordionTrigger>
              </div>
              {!summary.isNonResident && (
                <>
                  <span className="text-muted-foreground text-sm tabular-nums">
                    {mask(`-${formatSGD(summary.taxReliefs)}`)}
                  </span>
                  {onEditReliefs ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label="Edit tax reliefs"
                      className="relative after:absolute after:-inset-2.5 after:content-['']"
                      onClick={onEditReliefs}
                    >
                      <Pencil />
                    </Button>
                  ) : (
                    // Keeps the totals of both columns in line.
                    <span aria-hidden className="size-6 shrink-0" />
                  )}
                </>
              )}
            </div>
            <AccordionContent className="!px-0 pt-1 pb-0">
              {summary.isNonResident ? (
                <Row
                  label="Non-resident employment: higher of 15% or resident rates"
                  value="No personal reliefs"
                  variant="muted"
                />
              ) : (
                <>
                  <Row
                    label="Earned Income Relief"
                    value={`-${formatSGD(summary.earnedIncomeRelief)}`}
                    variant="muted"
                  />
                  {summary.nsmanRelief > 0 && (
                    <Row
                      label="NSMan Relief"
                      value={`-${formatSGD(summary.nsmanRelief)}`}
                      variant="muted"
                    />
                  )}
                  {reliefItems.map((item) => (
                    <Row
                      key={item.label}
                      label={item.label}
                      value={`-${formatSGD(item.amount)}`}
                      variant="muted"
                    />
                  ))}
                  <Row
                    label="Requested reliefs (excluding CPF)"
                    value={`-${formatSGD(summary.taxReliefs)}`}
                    variant="muted"
                  />
                </>
              )}
            </AccordionContent>
          </AccordionItem>
        </Accordion>
        <Row
          label="Chargeable Income"
          value={formatSGD(summary.chargeableIncome)}
          indent
        />
        <Row
          label="Tax Payable"
          value={formatSGD(summary.taxPayable)}
          variant="negative"
          indent
        />
        <Row
          label="Effective Rate"
          value={`${(summary.effectiveRate * 100).toFixed(2)}%`}
          variant="muted"
          indent
        />

        <Separator className="my-2" />

        <Row
          label="Net (after CPF + Tax)"
          value={formatSGD(summary.netAfterCpfAndTax)}
          variant="positive"
        />
        <Row
          label="Average net per modelled month"
          value={formatSGD(summary.netAfterCpfAndTax / Math.max(months, 1))}
          variant="muted"
        />
      </CardContent>
    </Card>
  );
}

export function SalarySummary({
  records,
  profile,
  onSaveNsman,
}: SalarySummaryProps) {
  const { hidden, canReveal } = useAmountVisibility();
  const [reliefDialogOpen, setReliefDialogOpen] = useState(false);
  const {
    currentYear,
    currentYearRecords,
    monthsRecorded,
    ytdSalary,
    ytdBonus,
    ytdOneTime,
    estAnnualSalary,
    estAnnualBonus,
    estSummary,
    trueSummary,
    taxProfile,
    profileState,
    retryProfile,
    reliefState,
    retryReliefs,
    reliefItems,
  } = useSalaryYtdStats(records, profile);

  if (profileState !== 'ready') {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Tax and CPF estimates</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p
            role={profileState === 'error' ? 'alert' : 'status'}
            className="text-muted-foreground text-sm"
          >
            {profileState === 'loading'
              ? 'Loading your tax profile…'
              : profileState === 'error'
                ? 'Couldn’t load your tax profile. Your income records are still available.'
                : 'Add your birth year and confirm tax residency in Profile before viewing these estimates.'}
          </p>
          {profileState === 'error' ? (
            <Button onClick={retryProfile}>Retry tax profile</Button>
          ) : profileState === 'incomplete' ? (
            <Button asChild>
              <Link href={PAGE_ROUTES.PROFILE}>Complete profile</Link>
            </Button>
          ) : null}
        </CardContent>
      </Card>
    );
  }

  if (reliefState !== 'ready')
    return (
      <Card>
        <CardHeader>
          <CardTitle>Tax and CPF estimates</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p role={reliefState === 'error' ? 'alert' : 'status'}>
            {reliefState === 'loading'
              ? 'Loading your saved tax reliefs…'
              : 'Couldn’t load your saved tax reliefs. Your income records are still available.'}
          </p>
          {reliefState === 'error' && (
            <Button onClick={retryReliefs}>Retry tax reliefs</Button>
          )}
        </CardContent>
      </Card>
    );

  const isNonResident = taxProfile.residencyStatus === 'non_resident';
  const editReliefs = () => {
    if (canReveal()) setReliefDialogOpen(true);
  };

  return (
    <>
      {estSummary === null || trueSummary === null ? (
        <Card>
          <CardHeader>
            <CardTitle>Tax and CPF estimates unavailable</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p role="status">
              Recorded income remains available. CPF rules or amounts are
              unsupported for this estimate.
            </p>
            {!isNonResident && (
              <Button type="button" variant="outline" onClick={editReliefs}>
                Edit tax reliefs
              </Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="grid gap-6 sm:grid-cols-2">
            <SummaryColumn
              title="Estimated Annual"
              subtitle={
                monthsRecorded > 0
                  ? `Extrapolated from ${monthsRecorded} month(s) of ${currentYear} data`
                  : 'No salary data for this year'
              }
              summary={estSummary}
              breakdown={{
                recurring: estAnnualSalary,
                bonus: estAnnualBonus,
                oneTime: ytdOneTime,
              }}
              reliefItems={reliefItems}
              onEditReliefs={editReliefs}
            />
            <SummaryColumn
              title={`Recorded YTD (${currentYear})`}
              subtitle={`Based on ${currentYearRecords.length} recorded month(s); provisional AW ceiling`}
              incomeLabel="Recorded gross income"
              months={monthsRecorded}
              summary={trueSummary}
              breakdown={{
                recurring: ytdSalary,
                bonus: ytdBonus,
                oneTime: ytdOneTime,
              }}
              reliefItems={reliefItems}
            />
          </div>

          <p className="text-muted-foreground mt-3 text-xs">
            CPF assumes age 55 and below and full employee rates; eligibility
            and PR-stage rates are not established. Annual projections spread
            average recorded salary and bonus across 12 months; one-time income
            is counted as recorded and attracts no CPF. Recorded-year Additional
            Wage ceilings remain provisional until all employer wages are known.
            Resident personal reliefs, including CPF, are capped at SGD 80,000.
            Tax is before rebates, eligible deductions and special exemptions.
          </p>
        </>
      )}

      {hidden && !isNonResident && (
        <p className="text-muted-foreground text-sm">
          Show amounts before editing tax reliefs.
        </p>
      )}
      <TaxReliefsDialog
        open={reliefDialogOpen}
        onOpenChange={setReliefDialogOpen}
        earnedIncomeRelief={
          computeAutoReliefs(taxProfile, currentYear).earnedIncomeRelief
        }
        isNsman={taxProfile.isNsman}
        onSaveNsman={onSaveNsman}
        isNonResident={isNonResident}
      />
    </>
  );
}

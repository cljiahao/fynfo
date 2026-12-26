'use client';

import { useAmountVisibility } from '@/features/privacy';

import { StatCard } from '@/components/widgets';
import { formatSGDWhole } from '@/lib/utils/currency';
import { formatRecordedMonth } from '@/lib/utils/month';
import { monthlyTakeHome } from '../lib/take-home';
import type { SalaryData } from '../types';

interface SalarySummaryCardsProps {
  records: SalaryData[];
}

export function SalarySummaryCards({ records }: SalarySummaryCardsProps) {
  const { mask } = useAmountVisibility();
  const amount = (value: number | null) =>
    value !== null && Number.isFinite(value)
      ? mask(formatSGDWhole(value))
      : '—';

  // A bonus-only month has no salary to show, so both monthly cards skip it.
  const latest = records.findLast((r) =>
    r.lines.some((line) => line.type === 'salary')
  );
  const month = latest ? formatRecordedMonth(latest.id) : null;
  const takeHome = latest ? monthlyTakeHome(records, latest.id) : null;
  const takeHomeHint = !latest
    ? 'No records'
    : takeHome === null
      ? `Can't estimate CPF for ${month}`
      : [
          month,
          'before income tax',
          latest.bonus > 0 || latest.oneTime > 0 ? 'includes extras' : null,
        ]
          .filter(Boolean)
          .join(' · ');

  const year = new Date().getFullYear();
  const yearRecords = records.filter((r) => r.id.startsWith(`${year}-`));
  const count = yearRecords.length;

  return (
    <div className="grid gap-x-6 gap-y-2 sm:grid-cols-3">
      <StatCard
        compact
        label="Monthly salary"
        value={amount(latest?.recurring ?? null)}
        hint={month ?? 'No records'}
      />
      <StatCard
        compact
        label="Take-home after CPF"
        value={amount(takeHome)}
        hint={takeHomeHint}
      />
      <StatCard
        compact
        label="This year so far"
        value={amount(
          count > 0 ? yearRecords.reduce((sum, r) => sum + r.total, 0) : null
        )}
        hint={
          count > 0
            ? `${count} ${count === 1 ? 'month' : 'months'} recorded in ${year}`
            : `No records for ${year}`
        }
      />
    </div>
  );
}

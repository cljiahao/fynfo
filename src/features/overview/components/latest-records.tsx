'use client';

import { DashboardError } from '@/components/layout/dashboard-error';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { SectionHeader } from '@/components/widgets';
import {
  calculateTotal,
  CATEGORY_LABELS,
  type AssetCategory,
  type SnapshotData,
} from '@/features/assets';
import {
  EXPENSE_TYPE_LABELS,
  isCountedInExpenseTotals,
  type ExpenseData,
} from '@/features/expenses';
import { useAmountVisibility } from '@/features/privacy';
import { buildMonthlyReview } from '@/features/review';
import type { SalaryData } from '@/features/salary';
import { PAGE_ROUTES } from '@/lib/constants/routes';
import { formatSGDWhole } from '@/lib/utils/currency';
import Link from 'next/link';
import {
  useEffect,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
} from 'react';
import {
  DELTA_TONE_CLASS,
  deltaArrow,
  deltaTone,
  type DeltaTone,
} from '../lib/delta-tone';
import {
  salaryGlance,
  snapshotGlance,
  spendingGlance,
  topCategories,
} from '../lib/glance';
import { GlanceSkeleton } from './glance-skeleton';

type ReadState = 'loading' | 'error' | 'ready';
function periodLabel(period: string) {
  const date = new Date(
    `${period.length === 7 ? `${period}-01` : period}T00:00:00Z`
  );
  return Number.isNaN(date.valueOf())
    ? period
    : new Intl.DateTimeFormat('en-SG', {
        month: 'short',
        year: 'numeric',
        ...(period.length > 7 ? { day: 'numeric' as const } : {}),
        timeZone: 'UTC',
      }).format(date);
}
export function LatestRecords({
  snapshots,
  salary,
  expenses,
  assetsState,
  salaryState,
  expensesState,
  retryAssets,
  retrySalary,
  retryExpenses,
}: {
  snapshots?: SnapshotData[];
  salary?: SalaryData[];
  expenses?: ExpenseData[];
  assetsState: ReadState;
  salaryState: ReadState;
  expensesState: ReadState;
  retryAssets: () => void;
  retrySalary: () => void;
  retryExpenses: () => void;
}) {
  const { mask, hidden } = useAmountVisibility();
  const parts = new Intl.DateTimeFormat('en-SG', {
    timeZone: 'Asia/Singapore',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(new Date());
  const currentMonth = `${parts.find((part) => part.type === 'year')?.value}-${parts.find((part) => part.type === 'month')?.value}`;
  const assets =
    assetsState === 'ready'
      ? snapshotGlance(snapshots ?? [], calculateTotal)
      : undefined;
  const pay = salaryState === 'ready' ? salaryGlance(salary ?? []) : undefined;
  const spending =
    expensesState === 'ready'
      ? buildMonthlyReview(
          currentMonth,
          [],
          [],
          (expenses ?? []).filter((expense) =>
            isCountedInExpenseTotals(expense.type)
          )
        )
      : null;
  const spend =
    expensesState === 'ready'
      ? spendingGlance(expenses ?? [], currentMonth)
      : undefined;
  const money = (value: number) => mask(formatSGDWhole(value));
  const arrow = (value: number) => {
    const glyph = deltaArrow(value, hidden);
    return glyph ? `${glyph} ` : '';
  };

  const assetsLine = !assets
    ? 'No records yet'
    : assets.change === null
      ? 'First snapshot'
      : assets.change === 0
        ? 'No change since last snapshot'
        : `${arrow(assets.change)}${money(Math.abs(assets.change))} since last snapshot`;
  const assetsTone: DeltaTone = deltaTone(
    'assets',
    assets?.change ?? 0,
    hidden
  );
  const assetsDetail = assets ? (
    <>
      <DetailRow label="Snapshot" value={periodLabel(assets.latest.id)} />
      {topCategories(assets.latest.entries, 3).map(({ key, amount }) => (
        <DetailRow
          key={key}
          label={CATEGORY_LABELS[key as AssetCategory] ?? key}
          value={money(amount)}
        />
      ))}
    </>
  ) : null;

  const yearPct =
    pay?.yearPct == null ? null : Math.round(pay.yearPct * 10) / 10;
  const payLine = !pay
    ? 'No records yet'
    : yearPct === null || yearPct === 0
      ? `Since ${periodLabel(pay.sinceMonth)}`
      : `${arrow(yearPct)}${Math.abs(yearPct)}% vs a year ago`;
  const payTone: DeltaTone = deltaTone('income', yearPct ?? 0, hidden);
  const payDetail = pay ? (
    <>
      <DetailRow label="Record" value={periodLabel(pay.latest.id)} />
      <DetailRow
        label="Last raise"
        value={
          pay.lastRaise
            ? `+${Math.round(pay.lastRaise.pct * 10) / 10}% · ${periodLabel(pay.lastRaise.month)}`
            : 'None recorded'
        }
      />
      {pay.latestBonus && (
        <DetailRow
          label="Latest bonus"
          value={`${money(pay.latestBonus.amount)} · ${periodLabel(pay.latestBonus.month)}`}
        />
      )}
    </>
  ) : null;

  const spendDiff =
    spend &&
    spend.average !== null &&
    spending?.expenseCount &&
    spending.personalSpending != null
      ? spending.personalSpending - spend.average
      : null;
  const spendLine =
    spending?.personalSpending === null
      ? 'Some splits exceed the amount'
      : !spending?.expenseCount
        ? 'No expenses this month'
        : spendDiff === null
          ? 'No 12-month average yet'
          : Math.round(spendDiff) === 0
            ? 'In line with 12-month average'
            : `${arrow(spendDiff)}${money(Math.abs(spendDiff))} vs 12-month average`;
  const spendTone: DeltaTone = deltaTone(
    'spending',
    Math.round(spendDiff ?? 0),
    hidden
  );
  const spendDetail =
    spend && (spend.categories.length > 0 || spend.lastExpenseDate) ? (
      <>
        {spend.categories.map(({ key, amount }) => (
          <DetailRow
            key={key}
            label={
              EXPENSE_TYPE_LABELS[key as keyof typeof EXPENSE_TYPE_LABELS] ??
              key
            }
            value={money(amount)}
          />
        ))}
        {spend.lastExpenseDate && (
          <DetailRow
            label="Last expense"
            value={periodLabel(spend.lastExpenseDate)}
          />
        )}
      </>
    ) : null;

  const records: {
    label: string;
    state: ReadState;
    href: string;
    source: string;
    retry: () => void;
    value: string;
    line: string;
    tone: DeltaTone;
    detail: ReactNode;
  }[] = [
    {
      label: 'Total Assets',
      state: assetsState,
      href: PAGE_ROUTES.WEALTH,
      source: 'assets',
      retry: retryAssets,
      value: assets
        ? money(calculateTotal(assets.latest.entries))
        : 'Not recorded',
      line: assetsLine,
      tone: assetsTone,
      detail: assetsDetail,
    },
    {
      label: 'Salary',
      state: salaryState,
      href: PAGE_ROUTES.INCOME,
      source: 'salary',
      retry: retrySalary,
      value: pay ? money(pay.latest.recurring) : 'Not recorded',
      line: payLine,
      tone: payTone,
      detail: payDetail,
    },
    {
      label: 'Spending this month',
      state: expensesState,
      href: PAGE_ROUTES.SPENDING,
      source: 'expenses',
      retry: retryExpenses,
      value:
        spending?.personalSpending === null
          ? 'Check shared splits'
          : spending?.expenseCount
            ? money(spending.personalSpending)
            : 'Not recorded',
      line: spendLine,
      tone: spendTone,
      detail: spendDetail,
    },
  ];
  return (
    <section aria-labelledby="latest-records-heading" className="space-y-4">
      <SectionHeader id="latest-records-heading" title="At a glance" />
      <div className="grid gap-6 sm:grid-cols-3">
        {records.map((record) => (
          <section
            key={record.source}
            aria-label={record.label}
            className="min-w-0 space-y-2 border-b pb-5"
          >
            {record.state === 'loading' ? (
              <GlanceSkeleton source={record.source} />
            ) : record.state === 'error' ? (
              <DashboardError
                compact
                title={`Couldn’t load ${record.source}`}
                reset={record.retry}
              />
            ) : (
              <>
                <Link
                  href={record.href}
                  className="text-sm font-medium underline underline-offset-4"
                >
                  {record.label}
                </Link>
                <GlanceFigure
                  label={record.label}
                  value={record.value}
                  line={record.line}
                  tone={record.tone}
                  detail={record.detail}
                />
              </>
            )}
          </section>
        ))}
      </div>
    </section>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right tabular-nums">{value}</dd>
    </div>
  );
}

// Hover previews the detail for mouse users; a click or tap pins it so touch
// and keyboard users get the same content. Escape and outside clicks close it.
function GlanceFigure({
  label,
  value,
  line,
  tone,
  detail,
}: {
  label: string;
  value: string;
  line: string;
  tone: DeltaTone;
  detail: ReactNode;
}) {
  const [pinned, setPinned] = useState(false);
  const [hovering, setHovering] = useState(false);
  const leaveTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(leaveTimer.current), []);
  const hoverStart = (event: PointerEvent<HTMLElement>) => {
    if (event.pointerType !== 'mouse') return;
    clearTimeout(leaveTimer.current);
    setHovering(true);
  };
  // The delay lets the pointer cross the gap between trigger and content.
  const hoverEnd = (event: PointerEvent<HTMLElement>) => {
    if (event.pointerType !== 'mouse') return;
    clearTimeout(leaveTimer.current);
    leaveTimer.current = setTimeout(() => setHovering(false), 150);
  };
  const body = (
    <>
      <span className="block text-2xl font-semibold break-words tabular-nums">
        {value}
      </span>
      <span className={`${DELTA_TONE_CLASS[tone]} block text-sm`}>{line}</span>
    </>
  );
  if (!detail) return <div>{body}</div>;
  return (
    <Popover
      open={pinned || hovering}
      onOpenChange={(next) => {
        if (next) return;
        clearTimeout(leaveTimer.current);
        setPinned(false);
        setHovering(false);
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`${label} details`}
          className="focus-visible:ring-ring block w-full rounded-sm text-left focus-visible:ring-2 focus-visible:outline-hidden"
          onClick={(event) => {
            event.preventDefault();
            clearTimeout(leaveTimer.current);
            if (pinned) {
              setPinned(false);
              setHovering(false);
            } else {
              setPinned(true);
            }
          }}
          onPointerEnter={hoverStart}
          onPointerLeave={hoverEnd}
        >
          {body}
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-64 space-y-1 p-3"
        onOpenAutoFocus={(event) => event.preventDefault()}
        onPointerEnter={hoverStart}
        onPointerLeave={hoverEnd}
      >
        <dl className="space-y-1">{detail}</dl>
      </PopoverContent>
    </Popover>
  );
}

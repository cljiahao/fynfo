'use client';

import { DashboardError } from '@/components/layout/dashboard-error';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { ColorSwatch } from '@/components/widgets';
import type { ExpenseData } from '@/features/expenses';
import { useAmountVisibility } from '@/features/privacy';
import type { SalaryData } from '@/features/salary';
import { chartColor } from '@/lib/chart-palette';
import {
  Bar,
  BarChart,
  CHART_AXIS_TICK_PROPS,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from '@/lib/recharts';
import { formatSGDWhole } from '@/lib/utils/currency';
import { formatRecordedMonth } from '@/lib/utils/month';
import type { TooltipContentProps } from 'recharts/types/component/Tooltip';
import { DELTA_TONE_CLASS, deltaTone } from '../lib/delta-tone';
import {
  buildTakeHomeSeries,
  type TakeHomeMonth,
} from '../lib/take-home-series';
import { TakeHomeChartSkeleton } from './take-home-chart';

const TAKE_HOME_COLOR = chartColor(3);
const SPENDING_COLOR = chartColor(2);

type ReadState = 'loading' | 'error' | 'ready';

const dollars = (cents: number) => formatSGDWhole(cents / 100);
const savedLabel = (cents: number) => (cents < 0 ? 'Overspent' : 'Saved');

// Short enough for 12 labels and their axis to fit a phone screen.
const axisAmount = (value: number) =>
  Math.abs(value) >= 1000
    ? `${value < 0 ? '-' : ''}$${Math.abs(value) / 1000}k`
    : `${value < 0 ? '-' : ''}$${Math.abs(value)}`;

function singaporeMonth(): string {
  const parts = new Intl.DateTimeFormat('en-SG', {
    timeZone: 'Asia/Singapore',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(new Date());
  const get = (type: string) => parts.find((part) => part.type === type)?.value;
  return `${get('year')}-${get('month')}`;
}

function MonthTick({
  x,
  y,
  month,
  missing,
}: {
  x: number;
  y: number;
  month: string;
  missing: boolean;
}) {
  return (
    <text x={x} y={y} textAnchor="middle" fontSize={10} fill="currentColor">
      <tspan x={x} dy="0.8em">
        {formatRecordedMonth(month).slice(0, 3)}
      </tspan>
      {/* A second line, because a dash beside the month would collide on a phone. */}
      {missing && (
        <tspan x={x} dy="1.1em">
          –
        </tspan>
      )}
    </text>
  );
}

function TooltipRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-medium tabular-nums">{value}</span>
    </div>
  );
}

function MonthDetail({ row }: { row: TakeHomeMonth }) {
  const missing = [
    row.takeHome === null && !row.cpfUnknown && 'salary',
    row.spending === null && 'spending',
  ].filter(Boolean);
  return (
    <div className="bg-background space-y-1 rounded-md border px-3 py-2 text-xs shadow-md">
      <p className="font-semibold">{formatRecordedMonth(row.month)}</p>
      {row.takeHome === null || row.spending === null || row.saved === null ? (
        <>
          <p>Not recorded</p>
          {row.cpfUnknown && (
            <p className="text-muted-foreground">CPF can’t be worked out</p>
          )}
          {missing.length > 0 && (
            <p className="text-muted-foreground">
              Missing {missing.join(' and ')}
            </p>
          )}
        </>
      ) : (
        <>
          <TooltipRow label="Take-home" value={dollars(row.takeHome)} />
          <TooltipRow
            label="Spending"
            value={dollars(row.spending + row.insurance)}
          />
          {row.insurance > 0 && (
            <TooltipRow
              label="of which insurance"
              value={dollars(row.insurance)}
            />
          )}
          <TooltipRow
            label={savedLabel(row.saved)}
            value={dollars(Math.abs(row.saved))}
          />
        </>
      )}
    </div>
  );
}

export function TakeHomeChart({
  salary,
  expenses,
  salaryState,
  expensesState,
  retrySalary,
  retryExpenses,
}: {
  salary?: SalaryData[];
  expenses?: ExpenseData[];
  salaryState: ReadState;
  expensesState: ReadState;
  retrySalary: () => void;
  retryExpenses: () => void;
}) {
  const { hidden, mask } = useAmountVisibility();
  // A failed refresh keeps the figures already read, so only a read with nothing to show fails.
  if (!salary || !expenses) {
    const salaryFailed = !salary && salaryState === 'error';
    const expensesFailed = !expenses && expensesState === 'error';
    if (!salaryFailed && !expensesFailed) return <TakeHomeChartSkeleton />;
    return (
      <Card>
        <CardContent>
          <DashboardError
            compact
            title="Couldn’t load take-home vs spending"
            reset={() => {
              if (salaryFailed) retrySalary();
              if (expensesFailed) retryExpenses();
            }}
          />
        </CardContent>
      </Card>
    );
  }

  const rows = buildTakeHomeSeries(salary, expenses, singaporeMonth());
  const complete = rows.filter((row) => row.saved !== null);
  const saved = complete.reduce((sum, row) => sum + (row.saved ?? 0), 0);
  const data = rows.map((row) => ({
    month: row.month,
    // One bar alone would look like everything saved or everything overspent.
    takeHome:
      row.saved === null || row.takeHome === null ? null : row.takeHome / 100,
    spending:
      row.saved === null || row.spending === null
        ? null
        : (row.spending + row.insurance) / 100,
  }));

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <CardTitle className="text-xl">Take-home vs spending</CardTitle>
          {complete.length > 0 && (
            <div className="min-w-0 sm:text-right">
              <p className="text-muted-foreground mb-0.5 text-sm">
                {hidden ? 'Saved' : savedLabel(saved)}
              </p>
              <p
                className={`text-2xl font-bold break-words tabular-nums ${DELTA_TONE_CLASS[deltaTone('assets', saved, hidden)]}`}
              >
                {mask(dollars(Math.abs(saved)))}
              </p>
              <p className="text-muted-foreground text-xs">
                {complete.length} of {rows.length} months recorded
              </p>
            </div>
          )}
        </div>
      </CardHeader>
      <CardContent>
        {complete.length === 0 ? (
          <CardDescription>
            Record salary and expenses for a month to compare them.
          </CardDescription>
        ) : hidden ? (
          <p className="text-muted-foreground flex h-[244px] items-center justify-center text-center text-sm">
            Show amounts to view this chart.
          </p>
        ) : (
          <>
            <div className="h-[220px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data} barCategoryGap="15%" barGap={1}>
                  <XAxis
                    dataKey="month"
                    interval={0}
                    height={32}
                    tickLine={false}
                    axisLine={false}
                    {...CHART_AXIS_TICK_PROPS}
                    tick={({ x, y, payload, index }) => (
                      <MonthTick
                        x={Number(x)}
                        y={Number(y)}
                        month={String(payload.value)}
                        missing={rows[index]?.saved === null}
                      />
                    )}
                  />
                  <YAxis
                    fontSize={11}
                    width={40}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={axisAmount}
                    {...CHART_AXIS_TICK_PROPS}
                  />
                  <Tooltip
                    // An incomplete month is all nulls and still has to say so.
                    filterNull={false}
                    cursor={{ fill: 'var(--muted)' }}
                    wrapperStyle={{ zIndex: 10 }}
                    content={({ active, label }: TooltipContentProps) => {
                      const row = rows.find((r) => r.month === label);
                      return active && row ? <MonthDetail row={row} /> : null;
                    }}
                  />
                  <Bar
                    dataKey="takeHome"
                    fill={TAKE_HOME_COLOR}
                    isAnimationActive={false}
                  />
                  <Bar
                    dataKey="spending"
                    fill={SPENDING_COLOR}
                    isAnimationActive={false}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <ul className="flex h-6 items-end justify-center gap-4 text-xs">
              <li className="flex items-center gap-1.5">
                <ColorSwatch color={TAKE_HOME_COLOR} className="size-2" />
                Take-home
              </li>
              <li className="flex items-center gap-1.5">
                <ColorSwatch color={SPENDING_COLOR} className="size-2" />
                Spending
              </li>
            </ul>
          </>
        )}
      </CardContent>
    </Card>
  );
}

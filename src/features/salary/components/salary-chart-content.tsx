'use client';

import { useAmountVisibility } from '@/features/privacy';

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { EmptyState } from '@/components/widgets';
import {
  Bar,
  BarChart,
  CHART_AXIS_TICK_PROPS,
  CHART_TOOLTIP_PROPS,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from '@/lib/recharts';
import { formatSGDWhole } from '@/lib/utils/currency';
import { formatRecordedMonth } from '@/lib/utils/month';
import { TrendingUp } from 'lucide-react';
import type { SalaryData } from '../types';

interface SalaryChartProps {
  records: SalaryData[];
}

const DESCRIPTION = 'Salary, bonus and one-time pay by month';

const ALL_LABELS: Record<string, string> = {
  recurring: 'Recurring salary',
  bonus: 'Bonus',
  oneTime: 'One-time',
};

export interface SalaryChartPoint {
  month: string;
  recurring: number;
  bonus: number;
  oneTime: number;
}

export function buildSalaryChartData(
  records: readonly SalaryData[]
): SalaryChartPoint[] {
  return records.map((r) => ({
    month: formatRecordedMonth(r.id),
    recurring: r.recurring,
    bonus: r.bonus,
    oneTime: r.oneTime,
  }));
}

export function SalaryChart({ records }: SalaryChartProps) {
  const { hidden } = useAmountVisibility();
  if (hidden) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Salary Growth</CardTitle>
          <CardDescription>{DESCRIPTION}</CardDescription>
        </CardHeader>
        <CardContent>
          <p
            className="text-muted-foreground flex h-[350px] items-center justify-center"
            role="status"
          >
            Show amounts to view the salary chart.
          </p>
        </CardContent>
      </Card>
    );
  }
  if (!records.length) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Salary Growth</CardTitle>
          <CardDescription>{DESCRIPTION}</CardDescription>
        </CardHeader>
        <CardContent>
          <EmptyState
            icon={TrendingUp}
            title="No salary records yet"
            description="Add salary records to see your growth chart"
            className="h-[300px] border-0"
          />
        </CardContent>
      </Card>
    );
  }

  const chartData = buildSalaryChartData(records);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Salary Growth</CardTitle>
        <CardDescription>{DESCRIPTION}</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="h-[350px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData}>
              <XAxis
                dataKey="month"
                fontSize={12}
                tickLine={false}
                axisLine={false}
                {...CHART_AXIS_TICK_PROPS}
              />
              <YAxis
                fontSize={12}
                tickLine={false}
                axisLine={false}
                tickFormatter={(v: number) => formatSGDWhole(v)}
                {...CHART_AXIS_TICK_PROPS}
              />
              <Tooltip
                cursor={{ fill: 'var(--muted)' }}
                formatter={(value: unknown, name: unknown) => [
                  formatSGDWhole(Number(value)),
                  ALL_LABELS[String(name)] ?? String(name),
                ]}
                {...CHART_TOOLTIP_PROPS}
              />
              <Legend
                formatter={(value: string) => ALL_LABELS[value] ?? value}
              />
              <Bar dataKey="recurring" stackId="income" fill="var(--chart-1)" />
              <Bar dataKey="bonus" stackId="income" fill="var(--chart-3)" />
              <Bar dataKey="oneTime" stackId="income" fill="var(--chart-4)" />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </CardContent>
    </Card>
  );
}

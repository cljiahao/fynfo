'use client';

import { useAmountVisibility } from '@/features/privacy';

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { ColorSwatch, ProgressBar } from '@/components/widgets';
import { chartColor } from '@/lib/chart-palette';
import {
  Bar,
  BarChart,
  Cell,
  CHART_AXIS_TICK_PROPS,
  CHART_TOOLTIP_PROPS,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from '@/lib/recharts';
import { formatSGDWhole } from '@/lib/utils/currency';
import { CATEGORIES, CATEGORY_COLORS, CATEGORY_LABELS } from '../constants';
import { calculateTotal } from '../lib/calculations';
import {
  PENSION_ACCOUNTS,
  pensionBalances,
  type PensionAccount,
} from '../lib/pension-account';
import type { AssetCategory, SnapshotData } from '../types';

interface CategoryBreakdownProps {
  snapshot: SnapshotData | undefined;
}

function sumCategory(
  entries: SnapshotData['entries'],
  category: AssetCategory
): number {
  return entries
    .filter((e) => e.category === category)
    .reduce((sum, e) => sum + e.amount, 0);
}

const CPF_COLORS: Record<PensionAccount, string> = {
  OA: chartColor(1),
  SA: chartColor(3),
  MA: chartColor(4),
  RA: chartColor(5),
  SRS: chartColor(7),
};

export function CategoryBreakdown({ snapshot }: CategoryBreakdownProps) {
  const { hidden, mask } = useAmountVisibility();
  if (!snapshot) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Latest Month Breakdown</CardTitle>
          <CardDescription>No data for current month</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const total = calculateTotal(snapshot.entries);

  const { balances } = pensionBalances(snapshot.entries);
  const cpfData = PENSION_ACCOUNTS.map((acc) => ({
    name: acc,
    amount: balances[acc],
  })).filter((d) => d.amount > 0);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Latest Month Breakdown</CardTitle>
        <CardDescription>{snapshot.id}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {CATEGORIES.map((cat) => {
          const amount = sumCategory(snapshot.entries, cat);
          const pct = total > 0 ? (amount / total) * 100 : 0;

          return (
            <div key={cat} className="space-y-1">
              <div className="flex-between text-sm">
                <span className="flex items-center gap-2">
                  <ColorSwatch
                    color={CATEGORY_COLORS[cat]}
                    className="size-3"
                  />
                  {CATEGORY_LABELS[cat]}
                </span>
                <span className="flex items-baseline gap-1.5">
                  <span className="font-medium">
                    {mask(formatSGDWhole(amount))}
                  </span>
                  <span className="text-muted-foreground text-xs tabular-nums">
                    {mask(`${Math.round(pct)}%`)}
                  </span>
                </span>
              </div>
              <div className="bg-muted h-2 rounded-full">
                <ProgressBar
                  segments={[
                    { pct: hidden ? 0 : pct, color: CATEGORY_COLORS[cat] },
                  ]}
                />
              </div>
            </div>
          );
        })}

        {cpfData.length > 0 && (
          <div className="border-t pt-3">
            <p className="text-muted-foreground mb-2 text-xs font-medium">
              CPF Breakdown
            </p>
            <div className="h-[120px] w-full">
              {hidden ? (
                <p role="status">Amounts hidden</p>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={cpfData}
                    layout="vertical"
                    margin={{ right: 80 }}
                  >
                    <XAxis type="number" hide />
                    <YAxis
                      type="category"
                      dataKey="name"
                      fontSize={11}
                      tickLine={false}
                      axisLine={false}
                      width={30}
                      {...CHART_AXIS_TICK_PROPS}
                    />
                    <Tooltip
                      formatter={(value: unknown) =>
                        mask(formatSGDWhole(Number(value)))
                      }
                      {...CHART_TOOLTIP_PROPS}
                    />
                    <Bar dataKey="amount" radius={[0, 4, 4, 0]} barSize={16}>
                      {cpfData.map((entry) => (
                        <Cell key={entry.name} fill={CPF_COLORS[entry.name]} />
                      ))}
                      <LabelList
                        dataKey="amount"
                        position="right"
                        fontSize={10}
                        className="fill-foreground"
                        formatter={(v: unknown) =>
                          mask(formatSGDWhole(Number(v)))
                        }
                      />
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

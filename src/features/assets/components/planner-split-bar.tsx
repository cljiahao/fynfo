'use client';

import { ProgressBar } from '@/components/widgets/progress-bar';
import { useAmountVisibility } from '@/features/privacy';
import { chartColor } from '@/lib/chart-palette';

/** One colour per plan line, shared by the bar and the rows that explain it. */
export const PLANNER_LINE_COLORS = {
  expenses: chartColor(8),
  buffer: chartColor(10),
  insurance: chartColor(4),
  tithe: chartColor(7),
  allowance: chartColor(12),
  household: chartColor(2),
  savings: chartColor(1),
  investment: chartColor(6),
} as const;

export type PlannerLineKey = keyof typeof PLANNER_LINE_COLORS;

export interface PlannerSplitLine {
  key: string;
  label: string;
  amount: number;
  color: string;
}

export interface PlannerSplitBarProps {
  /** In row order. */
  lines: PlannerSplitLine[];
  /** Take-home pay. */
  net: number;
}

export function PlannerSplitBar({ lines, net }: PlannerSplitBarProps) {
  const { hidden } = useAmountVisibility();
  const shown = hidden ? [] : lines.filter((line) => line.amount > 0);
  const total = shown.reduce((sum, line) => sum + line.amount, 0);
  // Scaling to the larger of the two keeps every part visible when over take-home.
  const scale = Math.max(net, total);
  const shareBase = net > 0 ? net : scale;
  const shares = shown
    .map(
      (line) => `${line.label} ${Math.round((line.amount / shareBase) * 100)}%`
    )
    .join(', ');
  const label = hidden
    ? 'Take-home split hidden'
    : shares
      ? `Take-home split: ${shares}`
      : 'Take-home split';

  return (
    <div
      role="img"
      aria-label={label}
      className="bg-muted h-2.5 w-full overflow-hidden rounded-full"
    >
      {shown.length > 0 && (
        <ProgressBar
          segments={shown.map((line) => ({
            pct: (line.amount / scale) * 100,
            color: line.color,
          }))}
        />
      )}
    </div>
  );
}

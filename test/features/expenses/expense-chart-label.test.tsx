// @vitest-environment jsdom
import { ExpenseChart } from '@/features/expenses/components/expense-chart-content';
import type { ExpenseData } from '@/features/expenses/types';
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { cloneElement, type ReactElement } from 'react';
import { afterEach, expect, it, vi } from 'vitest';

// jsdom has no layout, so the chart is given a size to draw its real SVG.
vi.mock('@/lib/recharts', async (original) => ({
  ...(await original<typeof import('@/lib/recharts')>()),
  ResponsiveContainer: ({
    children,
  }: {
    children: ReactElement<{ width: number; height: number }>;
  }) => cloneElement(children, { width: 600, height: 350 }),
}));

vi.mock('@/features/expenses/components/expense-anomaly-review', () => ({
  ExpenseAnomalyReview: () => null,
}));

afterEach(cleanup);

function expense(amount: number): ExpenseData {
  return {
    id: 'a',
    date: new Date().toISOString().slice(0, 10),
    item: 'Invented item',
    info: '',
    amount,
    type: 'other',
    splitType: 'self',
    splits: [],
  };
}

it('puts the average label above its line', () => {
  const { container } = render(<ExpenseChart expenses={[expense(100)]} />);
  const line = container.querySelector('.recharts-reference-line-line');
  const label = screen.getByText('Avg $100').closest('text');
  expect(line).not.toBeNull();
  expect(Number(label?.getAttribute('y'))).toBeLessThan(
    Number(line?.getAttribute('y1'))
  );
});

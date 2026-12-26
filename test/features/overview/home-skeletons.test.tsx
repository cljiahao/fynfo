// @vitest-environment jsdom
import { FreedomCardSkeleton } from '@/features/assets/components/freedom-card-skeleton';
import { GlanceSkeleton } from '@/features/overview/components/glance-skeleton';
import { TakeHomeChartSkeleton } from '@/features/overview/components/take-home-chart';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';

afterEach(cleanup);

it('announces the glance placeholder with the source name and no loading text', () => {
  render(<GlanceSkeleton source="salary" />);
  expect(screen.getByRole('status', { name: 'Loading salary' })).toBeTruthy();
  expect(screen.queryByText(/Loading/)).toBeNull();
});

it('announces the freedom card placeholder', () => {
  render(<FreedomCardSkeleton />);
  expect(
    screen.getByRole('status', { name: 'Loading financial freedom' })
  ).toBeTruthy();
});

it('announces the take-home chart placeholder', () => {
  render(<TakeHomeChartSkeleton />);
  expect(
    screen.getByRole('status', { name: 'Loading take-home vs spending' })
  ).toBeTruthy();
});

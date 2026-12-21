// @vitest-environment jsdom
import PlanPage from '@/app/dashboard/plan/page';
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const nav = vi.hoisted(() => ({ query: '', replace: vi.fn() }));

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(nav.query),
  useRouter: () => ({ replace: nav.replace }),
}));
vi.mock('@/features/assets', () => ({
  useSnapshots: () => ({
    data: [],
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
  usePlannerValues: () => null,
  FreedomCard: () => <p>freedom-card</p>,
  FreedomCardSkeleton: () => <p>freedom-loading</p>,
}));
vi.mock('@/app/dashboard/plan/monthly-plan', () => ({
  MonthlyPlan: () => <p>monthly-plan-body</p>,
}));
vi.mock('@/app/dashboard/settings/_sections/planner-section', () => ({
  PlannerSection: () => <p>assumptions-form</p>,
}));

afterEach(cleanup);

const pressed = (name: string) =>
  screen.getByRole('button', { name }).getAttribute('aria-pressed');

describe('plan page', () => {
  it('opens the Monthly plan by default', () => {
    nav.query = '';
    render(<PlanPage />);
    expect(pressed('Monthly plan')).toBe('true');
    expect(screen.getByText('monthly-plan-body')).toBeVisible();
  });

  it.each([
    ['freedom', 'Freedom', 'freedom-loading'],
    ['assumptions', 'Assumptions', 'assumptions-form'],
  ])('renders the %s tab', (view, label, text) => {
    nav.query = `view=${view}`;
    render(<PlanPage />);
    expect(pressed(label)).toBe('true');
    expect(screen.getByText(text)).toBeVisible();
  });

  it('falls back to the Monthly plan for an unknown view', () => {
    nav.query = 'view=nope';
    render(<PlanPage />);
    expect(pressed('Monthly plan')).toBe('true');
  });

  it('writes the chosen tab to ?view=', () => {
    nav.query = '';
    render(<PlanPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Assumptions' }));
    expect(nav.replace).toHaveBeenCalledWith(
      '/dashboard/plan?view=assumptions',
      {
        scroll: false,
      }
    );
  });
});

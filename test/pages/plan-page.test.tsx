import PlanPage from '@/app/dashboard/plan/page';
import { beforeEach, expect, it, vi } from 'vitest';

const redirect = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ redirect }));

beforeEach(() => redirect.mockClear());

it.each([
  [{}, '/dashboard?view=plan'],
  [{ view: 'monthly' }, '/dashboard?view=plan'],
  [{ view: 'assumptions' }, '/dashboard?view=plan'],
  [{ view: 'nope' }, '/dashboard?view=plan'],
  [{ view: 'freedom' }, '/dashboard?view=freedom'],
])('redirects the retired Plan page with %j', async (params, target) => {
  await PlanPage({ searchParams: Promise.resolve(params) });
  expect(redirect).toHaveBeenCalledExactlyOnceWith(target);
});

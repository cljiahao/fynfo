import InvestmentsPage from '@/app/dashboard/investments/page';
import ProfilePage from '@/app/dashboard/profile/page';
import ApiCallersPage from '@/app/dashboard/settings/api-callers/page';
import { beforeEach, expect, it, vi } from 'vitest';

const redirect = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ redirect }));

beforeEach(() => redirect.mockClear());

it.each([
  [ProfilePage, '/dashboard/settings'],
  [ApiCallersPage, '/dashboard/settings?section=advanced'],
  [InvestmentsPage, '/dashboard/settings?section=advanced'],
])('redirects to %#', (page, target) => {
  page();
  expect(redirect).toHaveBeenCalledWith(target);
});

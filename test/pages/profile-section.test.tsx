// @vitest-environment jsdom
import { ProfileSection } from '@/app/dashboard/settings/_sections/profile-section';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ household: { data: undefined as unknown } }));

vi.mock('@/features/household', () => ({
  useHousehold: () => h.household,
  MemberNameCard: () => <div>editable household name</div>,
}));
vi.mock('@/features/profile', () => ({
  ProfileForm: () => <div>profile form</div>,
  ExportDataCard: () => <div>export</div>,
}));

afterEach(cleanup);

it('shows the editable household name when the household is unlocked', () => {
  h.household = { data: { locked: false } };
  render(<ProfileSection accountName="Jo" />);
  expect(screen.getByText('editable household name')).toBeTruthy();
  expect(screen.queryByText('Jo')).toBeNull();
  expect(screen.getByRole('link', { name: 'Open Household' })).toBeTruthy();
});

it('shows the read-only account name when the household is locked', () => {
  h.household = { data: { locked: true } };
  render(<ProfileSection accountName="Jo" />);
  expect(screen.getByText('Jo')).toBeTruthy();
  expect(screen.queryByText('editable household name')).toBeNull();
});

it('offers household setup when none exists', () => {
  h.household = { data: null };
  render(<ProfileSection accountName={null} />);
  expect(screen.getByText('Not set')).toBeTruthy();
  const link = screen.getByRole('link', { name: 'Set up household' });
  expect(link.getAttribute('href')).toBe('/dashboard/household');
});

// @vitest-environment jsdom
import { ProfileSection } from '@/app/dashboard/settings/_sections/profile-section';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  household: {
    data: undefined as unknown,
    isPending: false,
    isError: false,
  },
}));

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
  h.household = { data: { locked: false }, isPending: false, isError: false };
  render(<ProfileSection accountName="Jo" />);
  expect(screen.getByText('editable household name')).toBeTruthy();
  expect(screen.queryByText('Jo')).toBeNull();
  expect(screen.queryByRole('link', { name: /household/i })).toBeNull();
});

it('shows the read-only account name when the household is locked', () => {
  h.household = { data: { locked: true }, isPending: false, isError: false };
  render(<ProfileSection accountName="Jo" />);
  expect(screen.getByText('Jo')).toBeTruthy();
  expect(screen.queryByText('editable household name')).toBeNull();
  expect(screen.queryByRole('link', { name: /household/i })).toBeNull();
});

it('offers household setup when none exists', () => {
  h.household = { data: null, isPending: false, isError: false };
  render(<ProfileSection accountName={null} />);
  expect(screen.getByText('Not set')).toBeTruthy();
  const link = screen.getByRole('link', { name: 'Set up household' });
  expect(link.getAttribute('href')).toBe('/dashboard/household');
});

it('hides the Household row while the household query is pending', () => {
  h.household = { data: undefined, isPending: true, isError: false };
  render(<ProfileSection accountName="Jo" />);
  expect(screen.queryByRole('link', { name: /household/i })).toBeNull();
});

it('hides the Household row when the household query errored', () => {
  h.household = { data: undefined, isPending: false, isError: true };
  render(<ProfileSection accountName="Jo" />);
  expect(screen.queryByRole('link', { name: /household/i })).toBeNull();
});

// @vitest-environment jsdom
import SettingsPage from '@/app/dashboard/settings/page';
import {
  resolveSection,
  SETTINGS_SECTIONS,
} from '@/app/dashboard/settings/sections';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  redirect: vi.fn(),
  user: null as unknown,
}));

vi.mock('next/navigation', () => ({ redirect: h.redirect }));
vi.mock('@/integrations/services/supabase', () => ({
  createSupabaseServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: h.user } }) },
  }),
}));
vi.mock('@/app/dashboard/settings/_sections/profile-section', () => ({
  ProfileSection: ({ accountName }: { accountName: string | null }) => (
    <div>profile body {accountName}</div>
  ),
  DataSection: () => <div>data body</div>,
}));
vi.mock('@/app/dashboard/settings/_sections/advanced-section', () => ({
  AdvancedSection: () => <div>advanced body</div>,
}));
vi.mock('@/app/dashboard/settings/_sections/help-section', () => ({
  HelpSection: () => <div>help body</div>,
}));

beforeEach(() => {
  h.redirect.mockClear();
  h.user = { email: 'jo@example.com', user_metadata: {} };
});
afterEach(cleanup);

async function renderSettings(params: Record<string, string> = {}) {
  render(await SettingsPage({ searchParams: Promise.resolve(params) }));
}

it('lists exactly Profile, Data, Advanced and Help', async () => {
  await renderSettings();
  const labels = screen
    .getAllByRole('link')
    .map((link) => link.textContent?.trim());
  expect(labels).toEqual(['Profile', 'Data', 'Advanced', 'Help']);
  expect(SETTINGS_SECTIONS).toHaveLength(4);
});

it('defaults to Profile and passes the account name', async () => {
  await renderSettings();
  expect(screen.getByText('profile body jo')).toBeTruthy();
});

it('prefers the full name over the email local part', async () => {
  h.user = { email: 'jo@example.com', user_metadata: { full_name: 'Jo Tan' } };
  await renderSettings();
  expect(screen.getByText('profile body Jo Tan')).toBeTruthy();
});

it.each([
  ['data', 'data body'],
  ['advanced', 'advanced body'],
  ['help', 'help body'],
])('honors ?section=%s', async (section, text) => {
  await renderSettings({ section });
  expect(screen.getByText(text)).toBeTruthy();
  expect(screen.queryByText(/profile body/)).toBeNull();
  expect(h.redirect).not.toHaveBeenCalled();
});

it.each([
  ['spending-rules', {}, '/dashboard/spending?view=rules'],
  ['planner', {}, '/dashboard/plan?view=assumptions'],
  ['tax-reliefs', {}, '/dashboard/income?view=tax'],
  ['household', {}, '/dashboard/household'],
  [
    'spending-rules',
    { add: 'manual' },
    '/dashboard/spending?view=rules&add=manual',
  ],
  ['planner', { foo: 'bar' }, '/dashboard/plan?view=assumptions&foo=bar'],
  ['household', { invite: 'abc' }, '/dashboard/household?invite=abc'],
])('redirects retired section %s with %j', async (section, extra, target) => {
  await renderSettings({ section, ...extra });
  expect(h.redirect).toHaveBeenCalledWith(target);
});

it('falls back to Profile for an unknown section', () => {
  expect(resolveSection('nope')).toBe('profile');
  expect(resolveSection(undefined)).toBe('profile');
});

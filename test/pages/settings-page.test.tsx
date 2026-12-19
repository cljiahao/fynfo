// @vitest-environment jsdom
import SettingsPage from '@/app/dashboard/settings/page';
import {
  resolveSection,
  SETTINGS_SECTIONS,
} from '@/app/dashboard/settings/sections';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('@/app/dashboard/settings/_sections/profile-section', () => ({
  ProfileSection: () => <div>profile body</div>,
  DataSection: () => <div>data body</div>,
}));
vi.mock('@/app/dashboard/settings/_sections/spending-rules-section', () => ({
  SpendingRulesSection: () => <a href="/dashboard/expenses">Open Expenses</a>,
}));
vi.mock('@/app/dashboard/settings/_sections/planner-section', () => ({
  PlannerSection: () => <div>planner body</div>,
}));
vi.mock('@/app/dashboard/settings/_sections/tax-reliefs-section', () => ({
  TaxReliefsSection: () => <div>reliefs body</div>,
}));
vi.mock('@/app/dashboard/settings/_sections/household-section', () => ({
  HouseholdSection: () => <div>household body</div>,
}));
vi.mock('@/app/dashboard/settings/_sections/advanced-section', () => ({
  AdvancedSection: () => <div>advanced body</div>,
}));
vi.mock('@/app/dashboard/settings/_sections/help-section', () => ({
  HelpSection: () => <div>help body</div>,
}));

afterEach(cleanup);

async function renderSettings(section?: string) {
  render(await SettingsPage({ searchParams: Promise.resolve({ section }) }));
}

it('lists every section in order', async () => {
  await renderSettings();
  const labels = screen
    .getAllByRole('link')
    .map((link) => link.textContent?.trim());
  expect(labels).toEqual(SETTINGS_SECTIONS.map((section) => section.label));
});

it('defaults to Profile', async () => {
  await renderSettings();
  expect(screen.getByText('profile body')).toBeTruthy();
});

it.each([
  ['spending-rules', 'Open Expenses'],
  ['planner', 'planner body'],
  ['tax-reliefs', 'reliefs body'],
  ['household', 'household body'],
  ['data', 'data body'],
  ['advanced', 'advanced body'],
  ['help', 'help body'],
])('honors ?section=%s', async (section, text) => {
  await renderSettings(section);
  expect(screen.getByText(text)).toBeTruthy();
  expect(screen.queryByText('profile body')).toBeNull();
});

it('falls back to Profile for an unknown section', () => {
  expect(resolveSection('nope')).toBe('profile');
  expect(resolveSection(undefined)).toBe('profile');
});

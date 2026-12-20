// @vitest-environment jsdom
import { SpendingRulesSection } from '@/app/dashboard/settings/_sections/spending-rules-section';
import { SETTINGS_SECTIONS } from '@/app/dashboard/settings/sections';
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('@/features/merchant-rules', () => ({
  useMerchantRulebook: () => ({ book: null, canEdit: false }),
  MerchantRuleManager: ({ embedded }: { embedded?: boolean }) => (
    <p>rule-manager {embedded ? 'embedded' : 'collapsed'}</p>
  ),
}));

afterEach(cleanup);

it('embeds the merchant rule manager instead of the placeholder link', () => {
  render(<SpendingRulesSection />);
  expect(screen.getByText('rule-manager embedded')).toBeVisible();
  expect(screen.queryByRole('link', { name: 'Open Expenses' })).toBeNull();
});

it('keeps the spending-rules section id', () => {
  expect(SETTINGS_SECTIONS.map((section) => section.key)).toContain(
    'spending-rules'
  );
});

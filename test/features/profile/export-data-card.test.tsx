// @vitest-environment jsdom
import { ExportDataCard } from '@/features/profile/components/export-data-card';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

const pending = vi.hoisted(() => ({ count: 0 }));
vi.mock('@/features/capture-keys', () => ({
  usePendingCaptureCount: () => ({ data: pending.count }),
}));
vi.mock('@/features/privacy', () => ({
  useAmountVisibility: () => ({ hidden: false }),
}));
vi.mock('@/features/profile/hooks/use-export-data', () => ({
  useExportData: () => ({ exportData: vi.fn(), isExporting: false }),
}));
vi.mock('@/features/profile/components/export-review', () => ({
  ExportReview: () => null,
}));

afterEach(cleanup);

function renderCard(count: number) {
  pending.count = count;
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ExportDataCard />
    </QueryClientProvider>
  );
}

it('adds nothing when no tap is waiting', () => {
  renderCard(0);
  expect(screen.queryByText(/not included in a backup/)).toBeNull();
  expect(screen.queryByText(/capture keys/i)).toBeNull();
});

it.each([
  [1, '1 unfiled Apple Pay tap is not included'],
  [3, '3 unfiled Apple Pay taps are not included'],
])('warns with the count of %s unfiled taps', (count, expected) => {
  renderCard(count);
  expect(screen.getByRole('status').textContent).toContain(expected);
});

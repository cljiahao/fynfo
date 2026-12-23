// @vitest-environment jsdom
import { ExportDataCard } from '@/features/profile/components/export-data-card';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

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

it('says capture keys and unfiled taps are not exported', () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ExportDataCard />
    </QueryClientProvider>
  );
  expect(
    screen.getByText(/neither are capture keys or unfiled Apple Pay taps/)
  ).toBeTruthy();
});

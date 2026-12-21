// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let pathname = '/dashboard';
vi.mock('next/navigation', () => ({ usePathname: () => pathname }));
const usePublish = vi.fn();
vi.mock('@/features/investment-api/hooks/use-publish-on-unlock', () => ({
  usePublishSummaryOnUnlock: (userId: string) => usePublish(userId),
}));

const { TimelineSummaryPublisher } =
  await import('@/features/investment-api/components/timeline-summary-publisher');

beforeEach(() => {
  usePublish.mockClear();
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('TimelineSummaryPublisher', () => {
  it('starts no reads on Home until Home has painted', async () => {
    pathname = '/dashboard';
    render(<TimelineSummaryPublisher userId="u1" />);
    expect(usePublish).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(usePublish).toHaveBeenCalledWith('u1');
  });

  it('starts immediately on other routes', () => {
    pathname = '/dashboard/wealth';
    render(<TimelineSummaryPublisher userId="u1" />);
    expect(usePublish).toHaveBeenCalledWith('u1');
  });
});

// @vitest-environment jsdom
import { HydrationReady, PageHydrationProvider } from '@/lib/page-hydration';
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
  it('starts no reads on Home until painted and hydrated', async () => {
    pathname = '/dashboard';
    const { rerender } = render(
      <PageHydrationProvider>
        <TimelineSummaryPublisher userId="u1" />
      </PageHydrationProvider>
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(usePublish).not.toHaveBeenCalled();
    rerender(
      <PageHydrationProvider>
        <TimelineSummaryPublisher userId="u1" />
        <HydrationReady />
      </PageHydrationProvider>
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(usePublish).toHaveBeenCalledWith('u1');
  });

  it('starts after the fallback when the signal never arrives', async () => {
    pathname = '/dashboard';
    render(
      <PageHydrationProvider>
        <TimelineSummaryPublisher userId="u1" />
      </PageHydrationProvider>
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3900);
    });
    expect(usePublish).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(usePublish).toHaveBeenCalledWith('u1');
  });

  it('waits for a new signal after the provider remounts on re-lock', async () => {
    pathname = '/dashboard';
    const tree = (ready: boolean) => (
      <PageHydrationProvider>
        <TimelineSummaryPublisher userId="u1" />
        {ready ? <HydrationReady /> : null}
      </PageHydrationProvider>
    );
    const first = render(tree(true));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(usePublish).toHaveBeenCalled();
    first.unmount();
    usePublish.mockClear();
    render(tree(false));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(usePublish).not.toHaveBeenCalled();
  });

  it('keeps publishing after leaving and re-entering Home', async () => {
    pathname = '/dashboard';
    const ui = (userId: string) => (
      <PageHydrationProvider>
        <TimelineSummaryPublisher userId={userId} />
        <HydrationReady />
      </PageHydrationProvider>
    );
    const { rerender } = render(ui('u1'));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    pathname = '/dashboard/wealth';
    rerender(ui('u2'));
    pathname = '/dashboard';
    rerender(ui('u3'));
    expect(usePublish).toHaveBeenLastCalledWith('u3');
  });

  it('starts immediately on other routes', () => {
    pathname = '/dashboard/wealth';
    render(<TimelineSummaryPublisher userId="u1" />);
    expect(usePublish).toHaveBeenCalledWith('u1');
  });
});

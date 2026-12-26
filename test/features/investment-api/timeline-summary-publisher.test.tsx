// @vitest-environment jsdom
import { HydrationReady, PageHydrationProvider } from '@/lib/page-hydration';
import { act, cleanup, render } from '@testing-library/react';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from 'vitest';

let pathname = '/dashboard';
vi.mock('next/navigation', () => ({ usePathname: () => pathname }));
const usePublish = vi.fn();
vi.mock('@/features/investment-api/hooks/use-publish-on-unlock', () => ({
  usePublishSummaryOnUnlock: (userId: string) => usePublish(userId),
}));

const { TimelineSummaryPublisher } =
  await import('@/features/investment-api/components/timeline-summary-publisher');

const markNames = () =>
  mark.mock.calls
    .filter(([name]) => name === 'fynfo:publisher-release')
    .map(([, options]) => options?.detail);

let mark: MockInstance<typeof performance.mark>;

beforeEach(() => {
  usePublish.mockClear();
  vi.useFakeTimers();
  mark = vi.spyOn(performance, 'mark');
});
afterEach(() => {
  cleanup();
  mark.mockRestore();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const gatedTree = (ready: boolean) => (
  <PageHydrationProvider>
    <TimelineSummaryPublisher userId="u1" />
    {ready ? <HydrationReady /> : null}
  </PageHydrationProvider>
);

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
      await vi.advanceTimersByTimeAsync(9900);
    });
    expect(usePublish).not.toHaveBeenCalled();
    expect(markNames()).toEqual([]);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(usePublish).toHaveBeenCalledWith('u1');
    expect(markNames()).toEqual(['fallback']);
  });

  it('releases on the signal when animation frames never run', async () => {
    pathname = '/dashboard';
    vi.stubGlobal('requestAnimationFrame', () => 0);
    render(
      <PageHydrationProvider>
        <TimelineSummaryPublisher userId="u1" />
        <HydrationReady />
      </PageHydrationProvider>
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(150);
    });
    expect(usePublish).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(usePublish).toHaveBeenCalledWith('u1');
    expect(markNames()).toEqual(['signal']);
  });

  it('waits for a new signal after the provider remounts on re-lock', async () => {
    pathname = '/dashboard';
    const first = render(gatedTree(true));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(usePublish).toHaveBeenCalled();
    first.unmount();
    usePublish.mockClear();
    render(gatedTree(false));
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
    expect(markNames()).toEqual(['signal']);
  });

  it('starts at once where no hydration provider exists', () => {
    pathname = '/dashboard/wealth';
    render(<TimelineSummaryPublisher userId="u1" />);
    expect(usePublish).toHaveBeenCalledWith('u1');
    expect(markNames()).toEqual([]);
  });

  it('starts no reads off Home until the page has hydrated', async () => {
    pathname = '/dashboard/wealth';
    const { rerender } = render(gatedTree(false));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(usePublish).not.toHaveBeenCalled();
    rerender(gatedTree(true));
    expect(usePublish).toHaveBeenCalledWith('u1');
    expect(markNames()).toEqual([]);
  });

  it('starts off Home at the fallback, without the Home timing mark', async () => {
    pathname = '/dashboard/wealth';
    render(
      <PageHydrationProvider>
        <TimelineSummaryPublisher userId="u1" />
      </PageHydrationProvider>
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(9900);
    });
    expect(usePublish).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(usePublish).toHaveBeenCalledWith('u1');
    expect(markNames()).toEqual([]);
  });
});

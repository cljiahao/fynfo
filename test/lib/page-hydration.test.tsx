// @vitest-environment jsdom
import {
  HydrationReady,
  PageHydrationProvider,
  usePageHydrated,
} from '@/lib/page-hydration';
import {
  HydrationBoundary,
  QueryClient,
  QueryClientProvider,
  dehydrate,
  useQuery,
} from '@tanstack/react-query';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(cleanup);

const KEY = ['snapshots'];

function Observer({ fetcher }: { fetcher: () => Promise<string[]> }) {
  useQuery({ queryKey: KEY, queryFn: fetcher, staleTime: 5 * 60_000 });
  return null;
}

function Gated({ fetcher }: { fetcher: () => Promise<string[]> }) {
  const hydrated = usePageHydrated();
  return hydrated ? <Observer fetcher={fetcher} /> : null;
}

function dehydratedState() {
  const server = new QueryClient();
  server.setQueryData(KEY, ['row']);
  return dehydrate(server);
}

describe('page hydration signal', () => {
  it('an observer mounted before the boundary payload fetches on its own', async () => {
    const fetcher = vi.fn().mockResolvedValue(['client']);
    const client = new QueryClient();
    await act(async () => {
      render(
        <QueryClientProvider client={client}>
          <Observer fetcher={fetcher} />
        </QueryClientProvider>
      );
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('an observer gated on the signal reads hydrated data without fetching', async () => {
    const fetcher = vi.fn().mockResolvedValue(['client']);
    const client = new QueryClient();
    await act(async () => {
      render(
        <QueryClientProvider client={client}>
          <PageHydrationProvider>
            <Gated fetcher={fetcher} />
            <HydrationBoundary state={dehydratedState()}>
              <HydrationReady />
            </HydrationBoundary>
          </PageHydrationProvider>
        </QueryClientProvider>
      );
    });
    expect(client.getQueryData(KEY)).toEqual(['row']);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('reports hydrated outside a provider', () => {
    function Probe() {
      return <p>{String(usePageHydrated())}</p>;
    }
    const { getByText } = render(<Probe />);
    expect(getByText('true')).toBeTruthy();
  });
});

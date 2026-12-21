// @vitest-environment jsdom
import {
  useVaultLock,
  VaultLockProvider,
} from '@/features/auth/components/vault-lock-context';
import {
  dehydrate,
  HydrationBoundary,
  QueryClient,
  QueryClientProvider,
  useQuery,
} from '@tanstack/react-query';
import { act, cleanup, render, screen } from '@testing-library/react';
import { type ReactNode, useEffect, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(cleanup);

const KEYS = ['snapshots', 'planner-settings', 'expenses', 'salary', 'plan'];

function freshState(at: number) {
  const server = new QueryClient();
  for (const key of KEYS)
    server.setQueryData([key], { key }, { updatedAt: at });
  return dehydrate(server);
}

let applyPayload: () => void = () => {};
let lockNow: () => void = () => {};
let beginUnlockNow: () => void = () => {};

function Layout({ children }: { children: ReactNode }) {
  const [payload, setPayload] = useState({
    id: 'p0',
    state: freshState(1_000),
  });
  useEffect(() => {
    applyPayload = () =>
      setPayload({ id: 'p1', state: freshState(Date.now()) });
  }, []);
  return (
    <VaultLockProvider initiallyUnlocked payloadId={payload.id}>
      <HydrationBoundary state={payload.state}>{children}</HydrationBoundary>
    </VaultLockProvider>
  );
}

function Reads({ fetchers }: { fetchers: Record<string, () => unknown> }) {
  const value = useVaultLock();
  useEffect(() => {
    lockNow = value.lock;
    beginUnlockNow = value.beginUnlock;
  });
  if (value.locked) return <p>gate</p>;
  return <Mounted fetchers={fetchers} />;
}

function Mounted({ fetchers }: { fetchers: Record<string, () => unknown> }) {
  return (
    <>
      {KEYS.map((key) => (
        <Read key={key} name={key} fetcher={fetchers[key]!} />
      ))}
    </>
  );
}

function Read({ name, fetcher }: { name: string; fetcher: () => unknown }) {
  const q = useQuery({
    queryKey: [name],
    queryFn: async () => fetcher(),
    staleTime: 5 * 60_000,
  });
  return <p>{`${name}:${q.fetchStatus}`}</p>;
}

describe('idle re-lock then unlock', () => {
  it('mounts on the fresh payload with the five hydrated keys idle and not refetched', async () => {
    const client = new QueryClient();
    const fetchers = Object.fromEntries(
      KEYS.map((k) => [k, vi.fn(() => ({ k, source: 'client' }))])
    );
    render(
      <QueryClientProvider client={client}>
        <Layout>
          <Reads fetchers={fetchers} />
        </Layout>
      </QueryClientProvider>
    );
    act(() => {
      client.clear();
      lockNow();
    });
    expect(screen.getByText('gate')).toBeTruthy();
    for (const fetcher of Object.values(fetchers)) fetcher.mockClear();
    act(() => beginUnlockNow());
    act(() => applyPayload());
    for (const key of KEYS) {
      expect(screen.getByText(`${key}:idle`)).toBeTruthy();
      expect(fetchers[key]).not.toHaveBeenCalled();
      const state = client.getQueryState([key]);
      expect(state?.fetchStatus).toBe('idle');
      expect(state?.dataUpdatedAt).toBeGreaterThan(1_000);
    }
  });
});

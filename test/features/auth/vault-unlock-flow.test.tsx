// @vitest-environment jsdom
import { useVaultLock } from '@/features/auth/components/vault-lock-context';
import { VaultUnlockFlow } from '@/features/auth/components/vault-unlock-flow';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deliverPayload, ServerPayloadProvider } from './server-payload';

const router = vi.hoisted(() => ({ refresh: vi.fn() }));
const crypto = vi.hoisted(() => ({
  deriveKeyClient: vi.fn(),
  deriveKeyLegacy: vi.fn(),
}));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('@/integrations/clients/supabase', () => ({
  createSupabaseBrowserClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'test-user' } } }) },
  }),
}));
vi.mock('@/lib/client-crypto', () => ({
  deriveKeyClient: crypto.deriveKeyClient,
  deriveKeyLegacy: crypto.deriveKeyLegacy,
}));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function vaultPosts(fetchMock: ReturnType<typeof vi.fn>) {
  return fetchMock.mock.calls.filter(
    ([url, init]) => url === '/api/vault' && init?.method === 'POST'
  );
}

describe('VaultUnlockFlow', () => {
  beforeEach(() => {
    router.refresh.mockReset();
    router.refresh.mockImplementation(deliverPayload);
    crypto.deriveKeyClient.mockReset();
    crypto.deriveKeyClient.mockResolvedValue('test-derived-key');
    crypto.deriveKeyLegacy.mockReset();
    crypto.deriveKeyLegacy.mockResolvedValue('test-legacy-key');
  });

  function mount(onUnlocked = vi.fn()) {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ServerPayloadProvider>
          <VaultUnlockFlow onUnlocked={onUnlocked} />
        </ServerPayloadProvider>
      </QueryClientProvider>
    );
    return onUnlocked;
  }

  it('requires matching confirmation before creating a first vault', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ initialized: false }),
      })
      .mockResolvedValue({
        ok: true,
        json: async () => ({ initialized: true }),
      });
    vi.stubGlobal('fetch', fetch);
    const unlocked = mount();
    await screen.findByRole('heading', { name: 'Create your vault' });
    expect(document.activeElement).toBe(
      screen.getByLabelText('6-digit vault PIN')
    );
    fireEvent.change(screen.getByLabelText('6-digit vault PIN'), {
      target: { value: '123456' },
    });
    fireEvent.change(screen.getByLabelText('Confirm vault PIN'), {
      target: { value: '654321' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create vault' }));
    expect(await screen.findByText('PINs do not match.')).toBeTruthy();
    expect(fetch).toHaveBeenCalledTimes(1);
    fireEvent.change(screen.getByLabelText('Confirm vault PIN'), {
      target: { value: '123456' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create vault' }));
    await waitFor(() => expect(unlocked).toHaveBeenCalledOnce());
    expect(fetch).toHaveBeenCalledWith(
      '/api/vault',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ derivedKey: 'test-derived-key' }),
      })
    );
  });

  it('blocks failed lifecycle reads and retries without initializing a vault', async () => {
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(new Error('private error'))
      .mockResolvedValue({
        ok: true,
        json: async () => ({ initialized: true }),
      });
    vi.stubGlobal('fetch', fetch);
    mount();
    await screen.findByText("Couldn't check your vault. Retry to continue.");
    expect(
      (
        screen.getByRole('button', {
          name: 'Unlock Vault',
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true);
    expect(screen.queryByLabelText('Confirm vault PIN')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() =>
      expect(
        (
          screen.getByRole('button', {
            name: 'Unlock Vault',
          }) as HTMLButtonElement
        ).disabled
      ).toBe(false)
    );
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(screen.queryByText('private error')).toBeNull();
  });

  it('names the PIN field and reveals the dashboard without any mounted queries', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ initialized: true }),
        })
        .mockResolvedValue({ ok: true })
    );
    const onUnlocked = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ServerPayloadProvider>
          <VaultUnlockFlow onUnlocked={onUnlocked} />
        </ServerPayloadProvider>
      </QueryClientProvider>
    );
    expect(screen.getByRole('dialog', { name: 'Vault Locked' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Log out' })).toBeTruthy();
    await waitFor(() =>
      expect(
        (
          screen.getByRole('button', {
            name: 'Unlock Vault',
          }) as HTMLButtonElement
        ).disabled
      ).toBe(false)
    );
    fireEvent.change(screen.getByLabelText('6-digit vault PIN'), {
      target: { value: '123456' },
    });
    fireEvent.submit(
      screen.getByRole('button', { name: 'Unlock Vault' }).closest('form')!
    );
    await waitFor(() => expect(onUnlocked).toHaveBeenCalled());
    expect(router.refresh).toHaveBeenCalledOnce();
  });

  it('reveals after the timeout when the refresh never settles', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ initialized: true }),
        })
        .mockResolvedValue({ ok: true });
      vi.stubGlobal('fetch', fetchMock);
      const client = new QueryClient();
      vi.spyOn(client, 'invalidateQueries').mockReturnValue(
        new Promise(() => {})
      );
      const onUnlocked = vi.fn();
      render(
        <QueryClientProvider client={client}>
          <ServerPayloadProvider>
            <VaultUnlockFlow onUnlocked={onUnlocked} />
          </ServerPayloadProvider>
        </QueryClientProvider>
      );
      await waitFor(() =>
        expect(
          (
            screen.getByRole('button', {
              name: 'Unlock Vault',
            }) as HTMLButtonElement
          ).disabled
        ).toBe(false)
      );
      fireEvent.change(screen.getByLabelText('6-digit vault PIN'), {
        target: { value: '123456' },
      });
      await vi.advanceTimersByTimeAsync(1000);
      expect(onUnlocked).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(6000);
      expect(onUnlocked).toHaveBeenCalledOnce();
      expect(vaultPosts(fetchMock)).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  async function submitPin() {
    await waitFor(() =>
      expect(
        (
          screen.getByRole('button', {
            name: 'Unlock Vault',
          }) as HTMLButtonElement
        ).disabled
      ).toBe(false)
    );
    fireEvent.change(screen.getByLabelText('6-digit vault PIN'), {
      target: { value: '123456' },
    });
    fireEvent.submit(
      screen.getByRole('button', { name: 'Unlock Vault' }).closest('form')!
    );
  }

  function stubVault() {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ initialized: true }),
        })
        .mockResolvedValue({ ok: true })
    );
  }

  it('does not reveal on the refresh transition alone, only on the refreshed payload or the timeout', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      stubVault();
      router.refresh.mockImplementation(() => undefined);
      const onUnlocked = mount();
      await submitPin();
      await vi.advanceTimersByTimeAsync(3000);
      expect(router.refresh).toHaveBeenCalledOnce();
      expect(onUnlocked).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(3500);
      expect(onUnlocked).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it('reveals as soon as the refreshed payload reports the vault unlocked', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      stubVault();
      let deliver = () => {};
      router.refresh.mockImplementation(() => {
        deliver = deliverPayload;
      });
      const onUnlocked = mount();
      await submitPin();
      await vi.advanceTimersByTimeAsync(1000);
      expect(onUnlocked).not.toHaveBeenCalled();
      deliver();
      await vi.advanceTimersByTimeAsync(10);
      expect(onUnlocked).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  function makeGrab() {
    let lockFn = () => {};
    function Grab() {
      const value = useVaultLock();
      useEffect(() => {
        lockFn = value.lock;
      });
      return null;
    }
    return { Grab, lock: () => lockFn() };
  }

  it('after a client-side lock waits for the refreshed payload, not the refresh transition', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      stubVault();
      router.refresh.mockImplementation(() => undefined);
      const onUnlocked = vi.fn();
      const { Grab, lock } = makeGrab();
      render(
        <QueryClientProvider client={new QueryClient()}>
          <ServerPayloadProvider initiallyUnlocked>
            <Grab />
            <VaultUnlockFlow onUnlocked={onUnlocked} />
          </ServerPayloadProvider>
        </QueryClientProvider>
      );
      act(() => lock());
      await submitPin();
      await vi.advanceTimersByTimeAsync(3000);
      expect(router.refresh).toHaveBeenCalledOnce();
      expect(onUnlocked).not.toHaveBeenCalled();
      deliverPayload();
      await vi.advanceTimersByTimeAsync(10);
      expect(onUnlocked).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it('falls back to the timeout after a client-side lock when no payload arrives', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      stubVault();
      router.refresh.mockImplementation(() => undefined);
      const onUnlocked = vi.fn();
      const { Grab, lock } = makeGrab();
      render(
        <QueryClientProvider client={new QueryClient()}>
          <ServerPayloadProvider initiallyUnlocked>
            <Grab />
            <VaultUnlockFlow onUnlocked={onUnlocked} />
          </ServerPayloadProvider>
        </QueryClientProvider>
      );
      act(() => lock());
      await submitPin();
      await vi.advanceTimersByTimeAsync(6500);
      expect(onUnlocked).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  // The sixth digit submits by itself; a second explicit submit would run a parallel attempt.
  async function typePin() {
    await waitFor(() =>
      expect(
        (
          screen.getByRole('button', {
            name: 'Unlock Vault',
          }) as HTMLButtonElement
        ).disabled
      ).toBe(false)
    );
    fireEvent.change(screen.getByLabelText('6-digit vault PIN'), {
      target: { value: '123456' },
    });
  }

  function holdable() {
    let resolveHeld = () => {};
    return {
      held: <T,>(value: T) =>
        new Promise<T>((resolve) => {
          resolveHeld = () => resolve(value);
        }),
      release: () => resolveHeld(),
    };
  }

  // Mirrors VaultGate: the flow stays mounted until the provider really opens.
  function mountGated() {
    const onUnlocked = vi.fn();
    let lockFn = () => {};
    function Gate() {
      const { locked, lock, unlock } = useVaultLock();
      useEffect(() => {
        lockFn = lock;
      });
      return locked ? (
        <VaultUnlockFlow
          onUnlocked={() => {
            onUnlocked();
            unlock();
          }}
        />
      ) : (
        <p>Dashboard open</p>
      );
    }
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ServerPayloadProvider>
          <Gate />
        </ServerPayloadProvider>
      </QueryClientProvider>
    );
    return { onUnlocked, lock: () => act(() => lockFn()) };
  }

  it('stays locked when the client locks during the reveal, and a later PIN starts afresh', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      // The reveal refetches the vault status, so every response needs a body.
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue({
          ok: true,
          json: async () => ({ initialized: true }),
        })
      );
      router.refresh.mockImplementation(() => undefined);
      const { onUnlocked, lock } = mountGated();
      await typePin();
      await vi.advanceTimersByTimeAsync(1000);
      expect(screen.getByText('Loading your dashboard…')).toBeTruthy();
      lock();
      await act(() => vi.advanceTimersByTimeAsync(6500));
      expect(onUnlocked).toHaveBeenCalledOnce();
      expect(screen.queryByText('Dashboard open')).toBeNull();

      // The field keeps its digits, so this is the form's own submit button.
      crypto.deriveKeyClient.mockReturnValue(new Promise(() => {}));
      await submitPin();
      expect(await screen.findByText('Unlocking your vault…')).toBeTruthy();
      expect(screen.queryByText('Loading your dashboard…')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it.each(['key derivation', 'the PIN check'])(
    'does not reveal when the client locks during %s, and the next PIN opens',
    async (stage) => {
      const { held, release } = holdable();
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ initialized: true }),
        })
        .mockResolvedValue({ ok: true });
      if (stage === 'key derivation')
        crypto.deriveKeyClient.mockReturnValueOnce(held('test-derived-key'));
      else fetchMock.mockReturnValueOnce(held({ ok: true }));
      vi.stubGlobal('fetch', fetchMock);
      const { onUnlocked, lock } = mountGated();
      await typePin();
      await waitFor(() =>
        stage === 'key derivation'
          ? expect(crypto.deriveKeyClient).toHaveBeenCalled()
          : expect(vaultPosts(fetchMock)).toHaveLength(1)
      );
      lock();
      await act(async () => release());
      await waitFor(() =>
        expect(
          screen.getByRole('button', { name: 'Unlock Vault' })
        ).toBeTruthy()
      );
      expect(router.refresh).not.toHaveBeenCalled();
      expect(onUnlocked).not.toHaveBeenCalled();
      expect(vaultPosts(fetchMock)).toHaveLength(
        stage === 'key derivation' ? 0 : 1
      );

      await submitPin();
      expect(await screen.findByText('Dashboard open')).toBeTruthy();
    }
  );

  it.each(['legacy key derivation', 'the migration POST'])(
    'stays locked when the client locks during %s',
    async (stage) => {
      const { held, release } = holdable();
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ initialized: true }),
        })
        .mockResolvedValueOnce({ ok: false, status: 409 });
      if (stage === 'the migration POST')
        fetchMock.mockReturnValueOnce(held({ ok: true }));
      else crypto.deriveKeyLegacy.mockReturnValueOnce(held('test-legacy-key'));
      fetchMock.mockResolvedValue({ ok: true });
      vi.stubGlobal('fetch', fetchMock);
      const { onUnlocked, lock } = mountGated();
      await typePin();
      await waitFor(() =>
        stage === 'the migration POST'
          ? expect(vaultPosts(fetchMock)).toHaveLength(2)
          : expect(crypto.deriveKeyLegacy).toHaveBeenCalled()
      );
      lock();
      await act(async () => release());
      await waitFor(() =>
        expect(
          screen.getByRole('button', { name: 'Unlock Vault' })
        ).toBeTruthy()
      );
      expect(vaultPosts(fetchMock)).toHaveLength(
        stage === 'the migration POST' ? 2 : 1
      );
      expect(router.refresh).not.toHaveBeenCalled();
      expect(onUnlocked).not.toHaveBeenCalled();
      expect(screen.queryByText('Dashboard open')).toBeNull();
    }
  );

  it('keeps ignoring payloads after a client lock when the next PIN is rejected', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ initialized: true }),
        })
        .mockResolvedValue({ ok: false, status: 401 })
    );
    const { lock } = mountGated();
    lock();
    await typePin();
    await screen.findByText('Incorrect PIN. Please try again.');
    deliverPayload();
    expect(screen.queryByText('Dashboard open')).toBeNull();
  });

  it('does not refresh the server render after a rejected PIN', async () => {
    router.refresh.mockClear();
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ initialized: true }),
        })
        .mockResolvedValue({ ok: false, status: 401 })
    );
    const onUnlocked = mount();
    await waitFor(() =>
      expect(
        (
          screen.getByRole('button', {
            name: 'Unlock Vault',
          }) as HTMLButtonElement
        ).disabled
      ).toBe(false)
    );
    fireEvent.change(screen.getByLabelText('6-digit vault PIN'), {
      target: { value: '123456' },
    });
    fireEvent.submit(
      screen.getByRole('button', { name: 'Unlock Vault' }).closest('form')!
    );
    await screen.findByText('Incorrect PIN. Please try again.');
    expect(router.refresh).not.toHaveBeenCalled();
    expect(onUnlocked).not.toHaveBeenCalled();
  });
});

it('associates PIN validation feedback with the editable field', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ initialized: true }),
    })
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ServerPayloadProvider>
        <VaultUnlockFlow />
      </ServerPayloadProvider>
    </QueryClientProvider>
  );
  const input = screen.getByLabelText('6-digit vault PIN');
  await waitFor(() => expect(document.activeElement).toBe(input));
  fireEvent.change(input, { target: { value: '12' } });
  fireEvent.submit(input.closest('form')!);
  const error = await screen.findByText('PIN must be 6 digits');
  expect(input.getAttribute('aria-describedby')).toBe(error.id);
  expect(error.id).not.toBe('');
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(input.closest('form')!.getAttribute('method')).toBe('post');
});

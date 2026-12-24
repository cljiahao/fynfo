// @vitest-environment jsdom
import { CaptureKeysManager } from '@/features/capture-keys';
import {
  onlineManager,
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const actions = vi.hoisted(() => ({
  listCaptureKeys: vi.fn(),
  createCaptureKeyAction: vi.fn(),
  revokeCaptureKeyAction: vi.fn(),
}));
vi.mock('@/features/capture-keys/actions/capture-keys-actions', () => actions);

const KEY = {
  id: '22222222-2222-4222-8222-222222222222',
  createdAt: '2026-12-23T00:00:00Z',
  lastUsedAt: null,
};
const SECRET = 'fynfo_cap_test-secret';

beforeEach(() => {
  actions.listCaptureKeys.mockReset().mockResolvedValue([]);
  actions.createCaptureKeyAction
    .mockReset()
    .mockResolvedValue({ ok: true, keyId: 'k', secret: SECRET, reset: false });
  actions.revokeCaptureKeyAction
    .mockReset()
    .mockResolvedValue({ ok: true, discarded: 1 });
});
afterEach(() => {
  cleanup();
  onlineManager.setOnline(true);
});

function renderManager(
  onSecretHeldChange?: (held: boolean) => void,
  client = new QueryClient()
) {
  render(
    <QueryClientProvider client={client}>
      <CaptureKeysManager onSecretHeldChange={onSecretHeldChange} />
    </QueryClientProvider>
  );
}

it('shows a new secret once, copies it and hides it on Done', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText },
    configurable: true,
  });
  renderManager();
  fireEvent.click(await screen.findByRole('button', { name: 'Create key' }));
  expect((await screen.findByTestId('capture-key-secret')).textContent).toBe(
    SECRET
  );
  fireEvent.click(screen.getByRole('button', { name: 'Copy key' }));
  expect(await screen.findByText('Copied')).toBeTruthy();
  expect(writeText).toHaveBeenCalledWith(SECRET);
  fireEvent.click(screen.getByRole('button', { name: 'Done' }));
  expect(screen.queryByText(SECRET)).toBeNull();
});

it('reports the secret as held from the request until Done', async () => {
  const held = vi.fn();
  renderManager(held);
  fireEvent.click(await screen.findByRole('button', { name: 'Create key' }));
  await screen.findByTestId('capture-key-secret');
  expect(held).toHaveBeenLastCalledWith(true);
  fireEvent.click(screen.getByRole('button', { name: 'Done' }));
  expect(held).toHaveBeenLastCalledWith(false);
});

it('holds while the request runs and releases when it fails', async () => {
  let settle: (value: unknown) => void = () => {};
  actions.createCaptureKeyAction.mockReturnValue(
    new Promise((resolve) => {
      settle = resolve;
    })
  );
  const held = vi.fn();
  renderManager(held);
  fireEvent.click(await screen.findByRole('button', { name: 'Create key' }));
  await waitFor(() => expect(held).toHaveBeenLastCalledWith(true));
  settle({ ok: false, message: 'Nope', reset: false });
  await screen.findByText('Nope');
  await waitFor(() => expect(held).toHaveBeenLastCalledWith(false));
});

it('fails and releases the hold instead of waiting while offline', async () => {
  actions.createCaptureKeyAction.mockRejectedValue(new Error('offline'));
  const held = vi.fn();
  renderManager(held);
  const create = await screen.findByRole('button', { name: 'Create key' });
  onlineManager.setOnline(false);
  fireEvent.click(create);
  await screen.findByText('Something went wrong. Please try again.');
  expect(actions.createCaptureKeyAction).toHaveBeenCalled();
  await waitFor(() => expect(create.hasAttribute('disabled')).toBe(false));
  expect(held.mock.calls.at(-1)?.[0] ?? false).toBe(false);
});

it('keeps a new secret on screen when the key list fails to reload', async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  renderManager(undefined, client);
  fireEvent.click(await screen.findByRole('button', { name: 'Create key' }));
  await screen.findByTestId('capture-key-secret');
  actions.listCaptureKeys.mockRejectedValue(new Error('down'));
  await client.refetchQueries();
  await waitFor(() =>
    expect(client.getQueryCache().getAll()[0]?.state.status).toBe('error')
  );
  expect(screen.getByTestId('capture-key-secret').textContent).toBe(SECRET);
});

it('warns when the capture keypair was reset', async () => {
  actions.createCaptureKeyAction.mockResolvedValue({
    ok: true,
    keyId: 'k',
    secret: SECRET,
    reset: true,
  });
  renderManager();
  fireEvent.click(await screen.findByRole('button', { name: 'Create key' }));
  expect((await screen.findByRole('alert')).textContent).toContain('reset');
});

it('revokes with the discard option', async () => {
  actions.listCaptureKeys.mockResolvedValue([KEY]);
  renderManager();
  fireEvent.click(await screen.findByRole('button', { name: 'Revoke' }));
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(screen.getByRole('button', { name: 'Revoke' }));
  await waitFor(() =>
    expect(actions.revokeCaptureKeyAction).toHaveBeenCalledWith({
      keyId: KEY.id,
      discardPending: true,
    })
  );
});

it('blocks a third key', async () => {
  actions.listCaptureKeys.mockResolvedValue([KEY, { ...KEY, id: 'b' }]);
  renderManager();
  const create = await screen.findByRole('button', { name: 'Create new key' });
  expect(create.hasAttribute('disabled')).toBe(true);
});

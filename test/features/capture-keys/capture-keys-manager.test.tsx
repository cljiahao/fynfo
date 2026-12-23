// @vitest-environment jsdom
import { CaptureKeysManager } from '@/features/capture-keys';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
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
afterEach(cleanup);

function renderManager() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CaptureKeysManager />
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

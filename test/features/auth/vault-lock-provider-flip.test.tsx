// @vitest-environment jsdom
import {
  useVaultLock,
  VaultLockProvider,
} from '@/features/auth/components/vault-lock-context';
import { act, cleanup, render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, describe, expect, it } from 'vitest';

afterEach(cleanup);

let api: ReturnType<typeof useVaultLock>;
function Probe() {
  const value = useVaultLock();
  useEffect(() => {
    api = value;
  });
  return <p>{value.locked ? 'locked' : 'open'}</p>;
}
const tree = (unlocked: boolean, userId = 'u1', payloadId = 'p0') => (
  <VaultLockProvider
    initiallyUnlocked={unlocked}
    userId={userId}
    payloadId={payloadId}
  >
    <Probe />
  </VaultLockProvider>
);

describe('VaultLockProvider following the server payload', () => {
  it('unlocks when the refreshed payload flips initiallyUnlocked to true', () => {
    const { rerender } = render(tree(false));
    expect(screen.getByText('locked')).toBeTruthy();
    rerender(tree(true));
    expect(screen.getByText('open')).toBeTruthy();
  });

  it('does not re-lock or re-unlock on unrelated renders', () => {
    const { rerender } = render(tree(true));
    act(() => api.lock());
    rerender(tree(true));
    expect(screen.getByText('locked')).toBeTruthy();
  });

  it('ignores a payload that lands after the user locked again', () => {
    const { rerender } = render(tree(false));
    act(() => api.lock());
    rerender(tree(true));
    expect(screen.getByText('locked')).toBeTruthy();
  });

  it('follows a payload again once a new unlock attempt has begun', () => {
    const { rerender } = render(tree(false));
    act(() => api.lock());
    act(() => api.beginUnlock());
    rerender(tree(true));
    expect(screen.getByText('open')).toBeTruthy();
  });

  it('does not unlock when the payload belongs to a different user', () => {
    const { rerender } = render(tree(false, 'u1'));
    rerender(tree(true, 'u2'));
    expect(screen.getByText('locked')).toBeTruthy();
  });

  it('does not unlock an invalidated session', () => {
    const { rerender } = render(tree(false));
    act(() => api.invalidate());
    rerender(tree(true));
    expect(screen.getByText('locked')).toBeTruthy();
  });

  it('refuses unlock() after a client lock until a new attempt begins', () => {
    render(tree(false));
    act(() => api.lock());
    act(() => api.unlock());
    expect(screen.getByText('locked')).toBeTruthy();
    act(() => api.beginUnlock());
    act(() => api.unlock());
    expect(screen.getByText('open')).toBeTruthy();
  });

  describe('with a payload stamp (client-side lock, server prop still true)', () => {
    it('opens on a new stamp after beginUnlock', () => {
      const { rerender } = render(tree(true, 'u1', 'a'));
      act(() => api.lock());
      act(() => api.beginUnlock());
      rerender(tree(true, 'u1', 'b'));
      expect(screen.getByText('open')).toBeTruthy();
    });

    it('stays locked until the stamp changes', () => {
      const { rerender } = render(tree(true, 'u1', 'a'));
      act(() => api.lock());
      act(() => api.beginUnlock());
      rerender(tree(true, 'u1', 'a'));
      expect(screen.getByText('locked')).toBeTruthy();
    });

    it('ignores a new stamp that lands after the user locked again', () => {
      const { rerender } = render(tree(true, 'u1', 'a'));
      act(() => api.lock());
      act(() => api.beginUnlock());
      act(() => api.lock());
      rerender(tree(true, 'u1', 'b'));
      expect(screen.getByText('locked')).toBeTruthy();
    });

    it('does not open on a new stamp that reports the vault locked', () => {
      const { rerender } = render(tree(false, 'u1', 'a'));
      rerender(tree(false, 'u1', 'b'));
      expect(screen.getByText('locked')).toBeTruthy();
    });

    it('never opens an invalidated identity', () => {
      const { rerender } = render(tree(true, 'u1', 'a'));
      act(() => api.invalidate());
      rerender(tree(true, 'u1', 'b'));
      expect(screen.getByText('locked')).toBeTruthy();
    });
  });
});

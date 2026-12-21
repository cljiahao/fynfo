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
const tree = (unlocked: boolean, userId = 'u1') => (
  <VaultLockProvider initiallyUnlocked={unlocked} userId={userId}>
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

  it('does not unlock an invalidated session', () => {
    const { rerender } = render(tree(false));
    act(() => api.invalidate());
    rerender(tree(true));
    expect(screen.getByText('locked')).toBeTruthy();
  });
});

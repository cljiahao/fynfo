import { VaultLockProvider } from '@/features/auth/components/vault-lock-context';
import { act } from '@testing-library/react';
import { type ReactNode, useEffect, useState } from 'react';

let deliver: (() => void) | null = null;

/** Stands in for the dashboard layout: its `initiallyUnlocked` prop flips when the refreshed payload lands. */
export function ServerPayloadProvider({ children }: { children: ReactNode }) {
  const [unlocked, setUnlocked] = useState(false);
  useEffect(() => {
    deliver = () => setUnlocked(true);
  }, []);
  return (
    <VaultLockProvider initiallyUnlocked={unlocked}>
      {children}
    </VaultLockProvider>
  );
}

export function deliverPayload(): void {
  act(() => deliver?.());
}

import { VaultLockProvider } from '@/features/auth/components/vault-lock-context';
import { act } from '@testing-library/react';
import { type ReactNode, useEffect, useState } from 'react';

let deliver: (() => void) | null = null;

/** Stands in for the dashboard layout: its `initiallyUnlocked` prop flips when the refreshed payload lands. */
export function ServerPayloadProvider({
  children,
  initiallyUnlocked = false,
}: {
  children: ReactNode;
  initiallyUnlocked?: boolean;
}) {
  const [unlocked, setUnlocked] = useState(initiallyUnlocked);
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

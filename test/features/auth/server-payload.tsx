import { VaultLockProvider } from '@/features/auth/components/vault-lock-context';
import { act } from '@testing-library/react';
import { type ReactNode, useEffect, useState } from 'react';

let deliver: (() => void) | null = null;

/** Stands in for the dashboard layout: a refreshed payload carries a new `payloadId` and reports the vault unlocked. */
export function ServerPayloadProvider({
  children,
  initiallyUnlocked = false,
}: {
  children: ReactNode;
  initiallyUnlocked?: boolean;
}) {
  const [unlocked, setUnlocked] = useState(initiallyUnlocked);
  const [payloadId, setPayloadId] = useState('p0');
  useEffect(() => {
    deliver = () => {
      setUnlocked(true);
      setPayloadId((id) => `${id}+`);
    };
  }, []);
  return (
    <VaultLockProvider initiallyUnlocked={unlocked} payloadId={payloadId}>
      {children}
    </VaultLockProvider>
  );
}

export function deliverPayload(): void {
  act(() => deliver?.());
}

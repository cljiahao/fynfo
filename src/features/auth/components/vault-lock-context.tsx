'use client';

import type { ReactNode } from 'react';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

interface VaultLockValue {
  locked: boolean;
  invalidated: boolean;
  invalidate: () => void;
  lock: () => void;
  unlock: () => void;
  /** Whether the latest server payload reported the vault unlocked. */
  serverUnlocked: boolean;
  /** Marks the start of an unlock attempt so a later payload may open the gate again. */
  beginUnlock: () => void;
}

const VaultLockContext = createContext<VaultLockValue | null>(null);

interface VaultLockProviderProps {
  initiallyUnlocked: boolean;
  userId?: string;
  children: ReactNode;
}

export function VaultLockProvider({
  initiallyUnlocked,
  userId,
  children,
}: VaultLockProviderProps) {
  const [locked, setLocked] = useState(!initiallyUnlocked);

  const [initialUserId] = useState(userId);
  const [identityInvalidated, setIdentityInvalidated] = useState(false);
  const invalidatedRef = useRef(false);
  const invalidated = identityInvalidated || userId !== initialUserId;
  const invalidate = useCallback(() => {
    invalidatedRef.current = true;
    setIdentityInvalidated(true);
    setLocked(true);
  }, []);

  const lockedByClientRef = useRef(false);
  const lock = useCallback(() => {
    lockedByClientRef.current = true;
    setLocked(true);
  }, []);
  const beginUnlock = useCallback(() => {
    lockedByClientRef.current = false;
  }, []);
  const unlock = useCallback(() => {
    if (!invalidatedRef.current) setLocked(false);
  }, []);

  // The unlock flow refreshes the server render; the payload that carries the new cookie state
  // arrives as a prop flip, which is the only signal that the layout data is ready to mount.
  const wasUnlockedRef = useRef(initiallyUnlocked);
  useEffect(() => {
    const flipped = initiallyUnlocked && !wasUnlockedRef.current;
    wasUnlockedRef.current = initiallyUnlocked;
    // A payload that lands after the user locked again is stale and must not reopen the vault.
    if (flipped && !invalidated && !lockedByClientRef.current) unlock();
  }, [initiallyUnlocked, invalidated, unlock]);

  const value = useMemo<VaultLockValue>(
    () => ({
      locked: locked || invalidated,
      invalidated,
      invalidate,
      lock,
      unlock,
      serverUnlocked: initiallyUnlocked,
      beginUnlock,
    }),
    [
      locked,
      invalidated,
      invalidate,
      lock,
      unlock,
      initiallyUnlocked,
      beginUnlock,
    ]
  );

  return (
    <VaultLockContext.Provider value={value}>
      {children}
    </VaultLockContext.Provider>
  );
}

export function useVaultLock(): VaultLockValue {
  const ctx = useContext(VaultLockContext);
  if (!ctx) {
    throw new Error('useVaultLock must be used within a VaultLockProvider');
  }
  return ctx;
}

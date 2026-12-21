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
  /** Marks the start of an unlock attempt so a later payload may open the gate again. */
  beginUnlock: () => void;
}

const VaultLockContext = createContext<VaultLockValue | null>(null);

interface VaultLockProviderProps {
  initiallyUnlocked: boolean;
  /**
   * Changes on every server render of the layout. The cookie can be cleared client-side without
   * a refresh, so the `initiallyUnlocked` prop alone cannot say whether a payload is fresh.
   */
  payloadId?: string;
  userId?: string;
  children: ReactNode;
}

export function VaultLockProvider({
  initiallyUnlocked,
  payloadId,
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

  // The unlock flow refreshes the server render; a new payload that reports the vault unlocked is
  // the only signal that the layout data is ready to mount. The stamp covers a client-side lock
  // where the stale prop already read true, so no false -> true flip can arrive.
  const wasUnlockedRef = useRef(initiallyUnlocked);
  const lastPayloadIdRef = useRef(payloadId);
  useEffect(() => {
    const flipped = initiallyUnlocked && !wasUnlockedRef.current;
    const restamped = payloadId !== lastPayloadIdRef.current;
    wasUnlockedRef.current = initiallyUnlocked;
    lastPayloadIdRef.current = payloadId;
    // A payload that lands after the user locked again is stale and must not reopen the vault.
    if (
      initiallyUnlocked &&
      (flipped || restamped) &&
      !invalidated &&
      !lockedByClientRef.current
    )
      unlock();
  }, [initiallyUnlocked, payloadId, invalidated, unlock]);

  const value = useMemo<VaultLockValue>(
    () => ({
      locked: locked || invalidated,
      invalidated,
      invalidate,
      lock,
      unlock,
      beginUnlock,
    }),
    [locked, invalidated, invalidate, lock, unlock, beginUnlock]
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

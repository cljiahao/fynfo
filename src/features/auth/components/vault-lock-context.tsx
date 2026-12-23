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
  /** Returns a check for whether `lock()` has been called since this call. */
  watchForLock: () => () => boolean;
}

const VaultLockContext = createContext<VaultLockValue | null>(null);

interface VaultLockProviderProps {
  initiallyUnlocked: boolean;
  /**
   * Changes on every server render of the layout. The cookie can be cleared client-side without
   * a refresh, so the `initiallyUnlocked` prop alone cannot say whether a payload is fresh.
   */
  payloadId: string;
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
  const lockCountRef = useRef(0);
  const lock = useCallback(() => {
    lockCountRef.current += 1;
    lockedByClientRef.current = true;
    setLocked(true);
  }, []);
  const beginUnlock = useCallback(() => {
    lockedByClientRef.current = false;
  }, []);
  // Separate from beginUnlock because an attempt must be watched from submit, while the
  // client-lock guard may only clear once the PIN is accepted.
  const watchForLock = useCallback(() => {
    const seen = lockCountRef.current;
    return () => lockCountRef.current !== seen;
  }, []);
  const unlock = useCallback(() => {
    // The reveal's fallback timeout can fire after the user locked or logged out.
    if (!invalidatedRef.current && !lockedByClientRef.current) setLocked(false);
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
      watchForLock,
    }),
    [locked, invalidated, invalidate, lock, unlock, beginUnlock, watchForLock]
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

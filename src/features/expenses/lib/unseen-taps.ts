import { loadLocal, saveLocal } from '@/lib/utils/local-store';

/** Bounds the key when the bell is never opened. */
const MAX_UNSEEN = 100;
const NONE: readonly string[] = [];

export interface UnseenTapsStore {
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => readonly string[];
  getServerSnapshot: () => readonly string[];
  add: (ids: readonly string[]) => void;
  markSeen: () => void;
}

/**
 * Saved taps the owner has not looked at. Only opaque expense ids leave memory, under a key
 * per account. Memory is the truth, so the badge still works without storage.
 */
export function createUnseenTapsStore(userId: string): UnseenTapsStore {
  const key = `fynfo_unseen_taps:${userId}`;
  const listeners = new Set<() => void>();
  let ids: readonly string[] | undefined;

  const read = () => {
    if (ids) return ids;
    const stored = loadLocal<unknown>(key, NONE);
    ids = Array.isArray(stored)
      ? stored.filter((id): id is string => typeof id === 'string')
      : NONE;
    return ids;
  };
  const write = (next: readonly string[]) => {
    ids = next;
    saveLocal(key, next);
    listeners.forEach((listener) => listener());
  };

  return {
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: read,
    getServerSnapshot: () => NONE,
    add: (added) => {
      if (added.length === 0) return;
      write([...new Set([...read(), ...added])].slice(-MAX_UNSEEN));
    },
    markSeen: () => {
      if (read().length > 0) write(NONE);
    },
  };
}

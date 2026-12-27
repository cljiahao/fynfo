/** Bounds the key when the bell is never opened. */
const MAX_UNSEEN = 100;
const NONE: readonly string[] = [];

export interface UnseenTapsStore {
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => readonly string[];
  getServerSnapshot: () => readonly string[];
  add: (ids: readonly string[]) => void;
  /** Forgets only `seen`; an id another tab added stays stored until it is counted. */
  markSeen: (seen: readonly string[]) => void;
}

/**
 * Saved taps the owner has not looked at. Only opaque expense ids leave memory, under a key
 * per account. Storage is shared between tabs, so every change starts from it; memory
 * stands in when storage is unavailable, so the badge still works.
 */
export function createUnseenTapsStore(userId: string): UnseenTapsStore {
  const key = `fynfo_unseen_taps:${userId}`;
  const listeners = new Set<() => void>();
  let ids: readonly string[] | undefined;

  let storageFailed = false;

  const stored = (): readonly string[] => {
    if (storageFailed) return ids ?? NONE;
    try {
      const value: unknown = JSON.parse(localStorage.getItem(key) ?? 'null');
      return Array.isArray(value)
        ? value.filter((id): id is string => typeof id === 'string')
        : NONE;
    } catch {
      return ids ?? NONE;
    }
  };
  // Cached, because a snapshot must keep its identity between changes.
  const read = () => (ids ??= stored());
  // `shown` is what this tab counts, which can be less than what is stored.
  const write = (next: readonly string[], shown = next) => {
    ids = shown;
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      storageFailed = true;
    }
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
      write([...new Set([...stored(), ...added])].slice(-MAX_UNSEEN));
    },
    markSeen: (seen) => {
      const unseen = (id: string) => !seen.includes(id);
      const current = stored();
      const next = current.filter(unseen);
      const shown = read().filter(unseen);
      if (next.length < current.length || shown.length < read().length)
        write(next, shown);
    },
  };
}

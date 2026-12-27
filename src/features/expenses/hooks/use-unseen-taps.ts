'use client';

import { useMemo, useSyncExternalStore } from 'react';
import { createUnseenTapsStore } from '../lib/unseen-taps';

export function useUnseenTaps(userId: string) {
  const store = useMemo(() => createUnseenTapsStore(userId), [userId]);
  const unseen = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getServerSnapshot
  );
  return { unseen, add: store.add, markSeen: store.markSeen };
}

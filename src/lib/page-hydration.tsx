'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

interface PageHydrationValue {
  hydrated: boolean;
  markHydrated: () => void;
}

const PageHydrationContext = createContext<PageHydrationValue | null>(null);

/**
 * Lets layout-level observers learn that the page's server-prefetched payload has hydrated.
 * Mount it inside the vault gate: locking unmounts it, so the next unlock starts unsignalled
 * instead of trusting a flag left by the previous payload.
 */
export function PageHydrationProvider({ children }: { children: ReactNode }) {
  const [hydrated, setHydrated] = useState(false);
  // Stable identity keeps HydrationReady's effect from re-running once the flag flips.
  const markHydrated = useCallback(() => setHydrated(true), []);
  const value = useMemo(
    () => ({ hydrated, markHydrated }),
    [hydrated, markHydrated]
  );
  return (
    <PageHydrationContext.Provider value={value}>
      {children}
    </PageHydrationContext.Provider>
  );
}

/** True when no provider exists, so consumers outside the dashboard never wait. */
export function usePageHydrated(): boolean {
  return useContext(PageHydrationContext)?.hydrated ?? true;
}

/**
 * Render inside a HydrationBoundary. Its effect runs in the commit that mounts the boundary,
 * and the state update it triggers re-renders after the boundary's own hydrate effect.
 */
export function HydrationReady() {
  const markHydrated = useContext(PageHydrationContext)?.markHydrated;
  useEffect(() => {
    markHydrated?.();
  }, [markHydrated]);
  return null;
}

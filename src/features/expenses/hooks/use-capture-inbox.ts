'use client';

import { PAGE_ROUTES } from '@/lib/constants/routes';
import { usePageHydrated } from '@/lib/page-hydration';
import { useQueryClient } from '@tanstack/react-query';
import { usePathname } from 'next/navigation';
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from 'react';
import {
  addCaptureInboxEntry,
  discardCaptureInboxEntry,
  runCaptureInbox,
} from '../actions/capture-inbox-actions';
import { EXPENSE_KEY } from '../constants';
import type { CaptureHeldEntry } from '../lib/capture-inbox';

/** Animation frames stop in a hidden window, so the paint wait needs a timer too. */
const PAINT_DEADLINE_MS = 200;
/** A failed or slow Home prefetch must not starve filing; matches the summary publisher. */
const HYDRATION_FALLBACK_MS = 4000;
const RERUN_INTERVAL_MS = 60_000;

/**
 * On Home, waits for first paint and the prefetched payload: server actions run one at a
 * time, and reading expenses before hydration would fetch what the page already carries.
 */
function useStartGate() {
  const onHome = usePathname() === PAGE_ROUTES.DASHBOARD;
  const hydrated = usePageHydrated();
  const [painted, setPainted] = useState(false);
  const [timedOut, setTimedOut] = useState(false);

  useEffect(() => {
    const done = () => setPainted(true);
    let afterFrame: ReturnType<typeof setTimeout> | undefined;
    const frame = requestAnimationFrame(() => {
      afterFrame = setTimeout(done, 0);
    });
    const deadline = setTimeout(done, PAINT_DEADLINE_MS);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(afterFrame);
      clearTimeout(deadline);
    };
  }, []);

  useEffect(() => {
    if (hydrated) return;
    const timer = setTimeout(() => setTimedOut(true), HYDRATION_FALLBACK_MS);
    return () => clearTimeout(timer);
  }, [hydrated]);

  return {
    ready: timedOut || (painted && !(onHome && !hydrated)),
    // Off Home the drain need not wait, but reading here would still race the
    // page's own payload.
    expensesReadable: hydrated || timedOut,
  };
}

function describeArrivals(saved: number, held: number): string {
  return [
    saved > 0 && `${saved} ${saved === 1 ? 'tap' : 'taps'} saved`,
    held > 0 && `${held} ${held === 1 ? 'tap needs' : 'taps need'} you`,
  ]
    .filter(Boolean)
    .join('. ');
}

/**
 * Owns the inbox drain, so it must be mounted exactly once. `onSaved` receives the ids of the
 * expenses it files and must be stable.
 */
export function useCaptureInbox(onSaved: (ids: string[]) => void) {
  const queryClient = useQueryClient();
  const { ready, expensesReadable } = useStartGate();
  const [held, setHeld] = useState<CaptureHeldEntry[]>([]);
  const [wasReset, setWasReset] = useState(false);
  const [checked, setChecked] = useState(false);
  const [checkFailed, setCheckFailed] = useState(false);
  // Read aloud once: set when something arrives, unchanged by navigation.
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [errorId, setErrorId] = useState<string | null>(null);
  const running = useRef(false);
  const mounted = useRef(false);
  const lastRun = useRef(0);
  const started = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // A first load still in flight is reused by an invalidation, not restarted, and would
  // miss the expense just saved.
  const refreshExpenses = useCallback(
    () =>
      void queryClient
        .cancelQueries({ queryKey: EXPENSE_KEY })
        .then(() => queryClient.invalidateQueries({ queryKey: EXPENSE_KEY })),
    [queryClient]
  );

  const run = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    lastRun.current = Date.now();
    let saved = 0;
    let newlyHeld = 0;
    let failed = false;
    // Emptied first, so the same words are read again for a later tap.
    setNotice('');
    try {
      let again = true;
      while (again && mounted.current) {
        const result = await runCaptureInbox();
        saved += result.filed.length;
        newlyHeld += result.newlyHeld;
        failed = result.failed;
        // Recorded even after a lock: the expenses exist, and are still unseen.
        onSaved(result.filed.map((entry) => entry.id));
        if (!mounted.current) break;
        setHeld(result.held);
        if (result.reset) setWasReset(true);
        again =
          result.hasMore &&
          !result.failed &&
          result.filed.length + result.newlyHeld > 0;
      }
    } catch {
      // A locked vault or a lost connection: the taps wait for the next run.
      failed = true;
    } finally {
      running.current = false;
      // Once, after the last batch; a lock clears the cache, so nothing to refresh then.
      if (saved > 0 && mounted.current) refreshExpenses();
      if (mounted.current) {
        setChecked(true);
        setCheckFailed(failed);
        setNotice(describeArrivals(saved, newlyHeld));
      }
    }
  }, [onSaved, refreshExpenses]);

  const start = useEffectEvent(() => void run());
  useEffect(() => {
    if (!ready) return;
    if (!started.current) {
      started.current = true;
      start();
    }
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastRun.current >= RERUN_INTERVAL_MS) start();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [ready]);

  const dropHeld = (id: string) =>
    setHeld((entries) => entries.filter((entry) => entry.id !== id));

  const act = async (id: string, action: () => Promise<void>) => {
    setBusy((ids) => new Set(ids).add(id));
    setErrorId(null);
    try {
      await action();
    } catch {
      setErrorId(id);
    } finally {
      setBusy((ids) => new Set([...ids].filter((other) => other !== id)));
    }
  };

  const add = (id: string, sgdAmount?: string) =>
    act(id, async () => {
      const outcome = await addCaptureInboxEntry(id, sgdAmount);
      if (outcome.status === 'reset') {
        // The server deleted the whole inbox with the keys.
        setHeld([]);
        setWasReset(true);
        return;
      }
      if (outcome.status === 'filed') {
        refreshExpenses();
        onSaved([outcome.entry.id]);
        setNotice(describeArrivals(1, 0));
      }
      if (outcome.status === 'filed' || outcome.status === 'gone') dropHeld(id);
      else if (outcome.status === 'duplicate') {
        setHeld((entries) =>
          entries.map((entry) =>
            entry.id === id ? { ...entry, reason: 'possible-duplicate' } : entry
          )
        );
      } else setErrorId(id);
    });

  const discard = (id: string) =>
    act(id, async () => {
      await discardCaptureInboxEntry(id);
      dropHeld(id);
    });

  const dismissReset = () => setWasReset(false);

  return {
    expensesReadable,
    held,
    wasReset,
    checked,
    checkFailed,
    notice,
    busy,
    errorId,
    add,
    discard,
    dismissReset,
  };
}

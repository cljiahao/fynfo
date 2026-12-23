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
function useStartGate(): boolean {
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

  const waiting = onHome && !hydrated;
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => setTimedOut(true), HYDRATION_FALLBACK_MS);
    return () => clearTimeout(timer);
  }, [waiting]);

  return timedOut || (painted && !waiting);
}

export function useCaptureInbox() {
  const queryClient = useQueryClient();
  const ready = useStartGate();
  const [held, setHeld] = useState<CaptureHeldEntry[]>([]);
  const [wasReset, setWasReset] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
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

  const refreshExpenses = useCallback(
    () => void queryClient.invalidateQueries({ queryKey: EXPENSE_KEY }),
    [queryClient]
  );

  const run = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    lastRun.current = Date.now();
    let filed = 0;
    try {
      let again = true;
      while (again && mounted.current) {
        const result = await runCaptureInbox();
        filed += result.filed;
        if (!mounted.current) break;
        setHeld(result.held);
        if (result.reset) setWasReset(true);
        again =
          result.hasMore &&
          !result.failed &&
          result.filed + result.newlyHeld > 0;
      }
    } catch {
      // A locked vault or a lost connection: the taps wait for the next run.
    } finally {
      running.current = false;
      // Once, after the last batch; a lock clears the cache, so nothing to refresh then.
      if (filed > 0 && mounted.current) refreshExpenses();
    }
  }, [refreshExpenses]);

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

  const remove = (id: string) =>
    setHeld((entries) => entries.filter((entry) => entry.id !== id));

  const act = async (id: string, action: () => Promise<void>) => {
    setBusy(id);
    setErrorId(null);
    try {
      await action();
    } catch {
      setErrorId(id);
    } finally {
      setBusy(null);
    }
  };

  const add = (id: string, sgdAmount?: string) =>
    act(id, async () => {
      const outcome = await addCaptureInboxEntry(id, sgdAmount);
      if (outcome === 'reset') {
        // The server deleted the whole inbox with the keys.
        setHeld([]);
        setWasReset(true);
        return;
      }
      if (outcome === 'filed') refreshExpenses();
      if (outcome === 'filed' || outcome === 'gone') remove(id);
      else if (outcome === 'duplicate') {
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
      remove(id);
    });

  return { held, wasReset, busy, errorId, add, discard };
}

'use client';

import { useQueryClient } from '@tanstack/react-query';
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from 'react';
import { captureExpense } from '../actions/capture-actions';
import { EXPENSE_KEY } from '../constants';
import {
  clearCaptureQueue,
  enqueueCapture,
  readCaptureQueue,
  removeCaptureQueueEntry,
  type CaptureQueueEntry,
  type CaptureQueueInput,
} from '../lib/capture-queue';

export type CaptureQueueRetryResult = 'cleared' | 'kept' | 'dropped';

/**
 * Retries run through the normal captureExpense action, so a locked vault just
 * waits and the server's capture id dedup turns a replay into `duplicate`.
 */
export function useCaptureQueue({ unlocked }: { unlocked: boolean }) {
  const queryClient = useQueryClient();
  const running = useRef(false);
  const [entries, setEntries] = useState<CaptureQueueEntry[]>(() =>
    readCaptureQueue()
  );
  const [retrying, setRetrying] = useState(false);
  const [droppedCount, setDroppedCount] = useState(0);

  const refresh = useCallback(() => setEntries(readCaptureQueue()), []);

  const enqueue = useCallback((input: CaptureQueueInput) => {
    const key = enqueueCapture(input);
    setEntries(readCaptureQueue());
    return key;
  }, []);

  const discard = useCallback((key: string) => {
    removeCaptureQueueEntry(key);
    setEntries(readCaptureQueue());
  }, []);

  const discardAll = useCallback(() => {
    clearCaptureQueue();
    setEntries([]);
  }, []);

  const attempt = useCallback(
    async (entry: CaptureQueueEntry): Promise<CaptureQueueRetryResult> => {
      try {
        const outcome = await captureExpense({
          amountCents: entry.amountCents,
          merchant: entry.merchant,
          card: entry.card,
          type: entry.type,
          at: entry.at,
          sgd: entry.sgd,
          saveAsNew: false,
        });
        if (outcome.status === 'saved') {
          void queryClient.invalidateQueries({ queryKey: EXPENSE_KEY });
          return 'cleared';
        }
        if (outcome.status === 'duplicate') return 'cleared';
        if (outcome.status === 'invalid') return 'dropped';
        return 'kept';
      } catch {
        return 'kept';
      }
    },
    [queryClient]
  );

  const retryEntries = useCallback(
    async (keys?: string[]) => {
      if (!unlocked || running.current) return;
      running.current = true;
      setRetrying(true);
      try {
        const wanted = keys ?? readCaptureQueue().map((entry) => entry.key);
        for (const key of wanted) {
          // Re-read so an entry discarded mid-run is never sent.
          const entry = readCaptureQueue().find((item) => item.key === key);
          if (!entry) continue;
          const result = await attempt(entry);
          if (result === 'kept') break;
          removeCaptureQueueEntry(entry.key);
          if (result === 'dropped') setDroppedCount((count) => count + 1);
        }
      } finally {
        running.current = false;
        setRetrying(false);
        refresh();
      }
    },
    [unlocked, attempt, refresh]
  );

  const retryAll = useEffectEvent(() => void retryEntries());
  useEffect(() => {
    if (!unlocked) return;
    const onOnline = () => retryAll();
    onOnline();
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [unlocked]);

  return {
    entries,
    retrying,
    droppedCount,
    enqueue,
    discard,
    discardAll,
    retryOne: (key: string) => retryEntries([key]),
  };
}

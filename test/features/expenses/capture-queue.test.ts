// @vitest-environment jsdom
import {
  CAPTURE_QUEUE_KEY,
  CAPTURE_QUEUE_MAX,
  CAPTURE_QUEUE_MAX_AGE_MS,
} from '@/features/expenses/constants';
import {
  clearCaptureQueue,
  enqueueCapture,
  readCaptureQueue,
  removeCaptureQueueEntry,
} from '@/features/expenses/lib/capture-queue';
import { beforeEach, describe, expect, it } from 'vitest';

const input = {
  merchant: 'Cafe',
  amountCents: 450,
  card: 'Visa',
  type: 'food_drink' as const,
  at: '2026-12-16T10:00:00+08:00',
  sgd: true,
};

beforeEach(() => localStorage.clear());

describe('capture queue', () => {
  it('stores only the documented fields', () => {
    enqueueCapture(input, 1000);
    const [stored] = JSON.parse(localStorage.getItem(CAPTURE_QUEUE_KEY)!);
    expect(Object.keys(stored).sort()).toEqual(
      [
        'amountCents',
        'at',
        'card',
        'key',
        'merchant',
        'queuedAt',
        'sgd',
        'type',
      ].sort()
    );
  });

  it('caps at the maximum and evicts the oldest first', () => {
    for (let i = 0; i < CAPTURE_QUEUE_MAX + 3; i += 1) {
      enqueueCapture({ ...input, merchant: `m${i}` }, 1000 + i);
    }
    const entries = readCaptureQueue(2000);
    expect(entries).toHaveLength(CAPTURE_QUEUE_MAX);
    expect(entries[0]?.merchant).toBe('m3');
  });

  it('prunes entries older than seven days on read', () => {
    enqueueCapture(input, 0);
    enqueueCapture({ ...input, merchant: 'New' }, CAPTURE_QUEUE_MAX_AGE_MS);
    const entries = readCaptureQueue(CAPTURE_QUEUE_MAX_AGE_MS + 1);
    expect(entries.map((e) => e.merchant)).toEqual(['New']);
    expect(JSON.parse(localStorage.getItem(CAPTURE_QUEUE_KEY)!)).toHaveLength(
      1
    );
  });

  it('survives corrupt JSON and drops invalid entries', () => {
    localStorage.setItem(CAPTURE_QUEUE_KEY, '{not json');
    expect(readCaptureQueue()).toEqual([]);
    expect(localStorage.getItem(CAPTURE_QUEUE_KEY)).toBeNull();

    enqueueCapture(input, Date.now());
    const good = JSON.parse(localStorage.getItem(CAPTURE_QUEUE_KEY)!);
    localStorage.setItem(
      CAPTURE_QUEUE_KEY,
      JSON.stringify([...good, { merchant: 'x' }, 'junk'])
    );
    expect(readCaptureQueue()).toHaveLength(1);
    expect(JSON.parse(localStorage.getItem(CAPTURE_QUEUE_KEY)!)).toHaveLength(
      1
    );

    localStorage.setItem(CAPTURE_QUEUE_KEY, '{"a":1}');
    expect(readCaptureQueue()).toEqual([]);
  });

  it('removes one entry and clears all', () => {
    const key = enqueueCapture(input)!;
    enqueueCapture({ ...input, merchant: 'Other' });
    removeCaptureQueueEntry(key);
    expect(readCaptureQueue().map((e) => e.merchant)).toEqual(['Other']);
    clearCaptureQueue();
    expect(readCaptureQueue()).toEqual([]);
  });

  it('rejects an invalid entry instead of storing it', () => {
    expect(enqueueCapture({ ...input, amountCents: 0 })).toBeNull();
    expect(readCaptureQueue()).toEqual([]);
  });
});

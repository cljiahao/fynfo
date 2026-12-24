'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  countPendingCaptures,
  createCaptureKeyAction,
  listCaptureKeys,
  revokeCaptureKeyAction,
} from '../actions/capture-keys-actions';
import type { RevokeCaptureKeyInput } from '../schemas/capture-keys-schemas';

const CAPTURE_KEYS_KEY = ['capture-keys'] as const;
const PENDING_COUNT_KEY = ['capture-pending-count'] as const;

export function usePendingCaptureCount() {
  return useQuery({
    queryKey: PENDING_COUNT_KEY,
    queryFn: () => countPendingCaptures(),
    // Taps arrive from outside this session, so a cached count goes stale unseen.
    staleTime: 0,
  });
}

export function useCaptureKeys() {
  return useQuery({
    queryKey: CAPTURE_KEYS_KEY,
    queryFn: () => listCaptureKeys(),
  });
}

export function useCreateCaptureKey() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => createCaptureKeyAction(),
    // Offline must fail rather than pause: a pending request keeps the setup
    // sheet from closing.
    networkMode: 'always',
    // The result carries the secret, which must not linger in the mutation cache.
    gcTime: 0,
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: CAPTURE_KEYS_KEY }),
  });
}

export function useRevokeCaptureKey() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: RevokeCaptureKeyInput) => revokeCaptureKeyAction(input),
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: CAPTURE_KEYS_KEY }),
        queryClient.invalidateQueries({ queryKey: PENDING_COUNT_KEY }),
      ]),
  });
}

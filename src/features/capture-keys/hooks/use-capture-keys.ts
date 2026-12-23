'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createCaptureKeyAction,
  listCaptureKeys,
  revokeCaptureKeyAction,
} from '../actions/capture-keys-actions';
import type { RevokeCaptureKeyInput } from '../schemas/capture-keys-schemas';

const CAPTURE_KEYS_KEY = ['capture-keys'] as const;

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
      queryClient.invalidateQueries({ queryKey: CAPTURE_KEYS_KEY }),
  });
}

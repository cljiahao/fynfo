'use client';

import { refreshQueriesAfterMutation } from '@/lib/query-refresh';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  getProfile,
  updateNsman,
  upsertProfile,
} from '../actions/profile-actions';
import type { ProfileFormValues } from '../schemas';

const PROFILE_KEY = ['profile'] as const;

export function useProfile() {
  return useQuery({
    queryKey: PROFILE_KEY,
    queryFn: () => getProfile(),
  });
}

export function useUpsertProfile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: ProfileFormValues) => upsertProfile(data),
    onSuccess: () => {
      void refreshQueriesAfterMutation(queryClient, PROFILE_KEY);
    },
  });
}

export function useUpdateNsman() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (isNsman: boolean) => updateNsman(isNsman),
    onSuccess: () => {
      void refreshQueriesAfterMutation(queryClient, PROFILE_KEY);
    },
  });
}

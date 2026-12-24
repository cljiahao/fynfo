'use server';

import { requireDbContext } from '@/lib/action-guard';
import { throwIfSupabaseError } from '@/lib/errors';
import { parseOrThrow } from '@/lib/validation/parse-or-throw';
import { nsmanSchema, profileSchema, type ProfileFormValues } from '../schemas';
import type { ProfileData } from '../types';

export async function getProfile(): Promise<ProfileData | null> {
  const { userId, supabase } = await requireDbContext();

  const { data, error } = await supabase
    .from('users_profile')
    .select('birth_year, is_nsman, residency_status')
    .eq('id', userId)
    .maybeSingle();

  throwIfSupabaseError(error, 'profile read');
  if (!data) return null;

  return {
    birthYear: data.birth_year,
    isNsman: data.is_nsman,
    residencyStatus: data.residency_status as ProfileData['residencyStatus'],
  };
}

// The profile form and the reliefs dialog share this row, so each write names
// only its own columns.
export async function upsertProfile(data: ProfileFormValues): Promise<void> {
  parseOrThrow(profileSchema, data, 'profile.upsert.input');
  const { userId, supabase } = await requireDbContext();

  const { error } = await supabase
    .from('users_profile')
    .update({
      birth_year: data.birthYear,
      residency_status: data.residencyStatus,
      updated_at: new Date().toISOString(),
    })
    .eq('id', userId);

  throwIfSupabaseError(error, 'profile write');
}

export async function updateNsman(isNsman: boolean): Promise<void> {
  parseOrThrow(nsmanSchema, isNsman, 'profile.nsman.input');
  const { userId, supabase } = await requireDbContext();

  const { data, error } = await supabase
    .from('users_profile')
    .update({ is_nsman: isNsman, updated_at: new Date().toISOString() })
    .eq('id', userId)
    .select('id');

  throwIfSupabaseError(error, 'profile write');
  // An update that matches no row succeeds silently and would read as saved.
  if (!data?.length) throw new Error('profile write failed');
}

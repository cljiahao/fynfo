import { createSupabaseServerClient } from '@/integrations/services/supabase';

/**
 * Whether the navigation should hold a Household place in the server render, so
 * the links do not shift under a finger once the browser's own read lands.
 * Membership is unencrypted, and RLS shows these rows to a household's own members
 * only, so any visible row answers yes. That needs no user id, so the read runs
 * beside the auth check instead of after it. Any failure answers no.
 */
export async function hasHousehold(): Promise<boolean> {
  try {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase
      .from('household_members')
      .select('household_id')
      .limit(1);
    return !error && (data?.length ?? 0) > 0;
  } catch {
    return false;
  }
}

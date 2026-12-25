-- Run only after the app calls vault_initialize and vault_reset: it removes the direct writes
-- that an older build uses for first unlock and reset.
-- RLS limits which row a session may write, not which columns. Columns added later stay closed
-- to session writes until they are granted here.
BEGIN;

REVOKE INSERT, UPDATE ON public.users_profile FROM PUBLIC, anon, authenticated;
GRANT UPDATE (birth_year, is_nsman, residency_status, updated_at)
  ON public.users_profile TO authenticated;

-- A REVOKE run by a role that did not make the grant does nothing and reports no error.
DO $$
DECLARE
  v_role text;
  v_privilege text;
  v_column text;
BEGIN
  FOREACH v_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    FOREACH v_privilege IN ARRAY ARRAY['INSERT', 'UPDATE'] LOOP
      IF pg_catalog.has_column_privilege(
        v_role, 'public.users_profile', 'vault_check_v2', v_privilege)
      THEN
        RAISE EXCEPTION '% can still % users_profile.vault_check_v2', v_role, v_privilege;
      END IF;
    END LOOP;
  END LOOP;
  FOREACH v_column IN ARRAY ARRAY['birth_year', 'is_nsman', 'residency_status', 'updated_at'] LOOP
    IF NOT pg_catalog.has_column_privilege(
      'authenticated', 'public.users_profile', v_column, 'UPDATE')
    THEN
      RAISE EXCEPTION 'authenticated lost UPDATE on users_profile.%', v_column;
    END IF;
  END LOOP;
END;
$$;

COMMIT;

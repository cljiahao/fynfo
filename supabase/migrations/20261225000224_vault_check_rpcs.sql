-- The only write paths for the vault check once session roles lose write access to it. Both
-- are service_role only, so a signed-in session has to go through /api/vault.
BEGIN;

CREATE FUNCTION public.vault_initialize(p_user_id uuid, p_email text, p_vault_check text)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_stored text;
BEGIN
  IF p_vault_check IS NULL OR p_vault_check = '' THEN
    RAISE EXCEPTION 'vault check required' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.users_profile (id, email)
    VALUES (p_user_id, p_email)
    ON CONFLICT (id) DO NOTHING;
  UPDATE public.users_profile SET vault_check_v2 = p_vault_check, vault_version = 2
    WHERE id = p_user_id AND vault_check_v2 IS NULL;
  -- A separate statement takes a new snapshot, so a caller that waited on the row lock reads
  -- the winner's check.
  SELECT vault_check_v2 INTO v_stored FROM public.users_profile WHERE id = p_user_id;
  RETURN v_stored;
END;
$$;

CREATE FUNCTION public.vault_reset(p_user_id uuid)
RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  UPDATE public.users_profile SET vault_check_v2 = NULL, vault_version = 1 WHERE id = p_user_id;
$$;

REVOKE ALL ON FUNCTION public.vault_initialize(uuid, text, text), public.vault_reset(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.vault_initialize(uuid, text, text), public.vault_reset(uuid)
  TO service_role;

COMMIT;

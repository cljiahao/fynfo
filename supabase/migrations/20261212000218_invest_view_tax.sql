-- The tax sealed view: widens the invest_views view CHECK to ('planning', 'cashflow',
-- 'portfolio', 'tax') and adds scope view:tax:read to both scope CHECKs and to the allowed lists
-- of invest_api_create_caller and invest_api_add_caller_scopes. invest_api_publish_view and
-- invest_api_get_view are unchanged: the publish scope is derived from the view name.
--
-- Rollback (manual; needs a backup spec per constitution 6.3 before running in production):
--   DELETE FROM invest_views WHERE view = 'tax'; remove view:tax:read from
--   invest_api_callers.scopes and invest_api_keys.scopes; then restore the view CHECK, both
--   scope CHECKs, invest_api_create_caller and invest_api_add_caller_scopes from
--   20261212000217_invest_view_portfolio.
BEGIN;

ALTER TABLE public.invest_views DROP CONSTRAINT IF EXISTS invest_views_view_check;
ALTER TABLE public.invest_views ADD CONSTRAINT invest_views_view_check
  CHECK (view IN ('planning', 'cashflow', 'portfolio', 'tax'));

ALTER TABLE public.invest_api_callers DROP CONSTRAINT IF EXISTS invest_api_callers_scopes_check;
ALTER TABLE public.invest_api_callers ADD CONSTRAINT invest_api_callers_scopes_check CHECK (
  cardinality(scopes) > 0
  AND scopes <@ ARRAY['summary:read', 'journal:meta', 'journal:append:plan',
                        'journal:append:sell_flag', 'journal:append:verdict',
                        'journal:append:decision', 'view:planning:read',
                        'view:cashflow:read', 'view:portfolio:read',
                        'view:tax:read']::text[]
);

ALTER TABLE public.invest_api_keys DROP CONSTRAINT IF EXISTS invest_api_keys_scopes_check;
ALTER TABLE public.invest_api_keys ADD CONSTRAINT invest_api_keys_scopes_check CHECK (
  cardinality(scopes) > 0
  AND scopes <@ ARRAY['summary:read', 'journal:meta', 'journal:append:plan',
                        'journal:append:sell_flag', 'journal:append:verdict',
                        'journal:append:decision', 'view:planning:read',
                        'view:cashflow:read', 'view:portfolio:read',
                        'view:tax:read']::text[]
);

CREATE OR REPLACE FUNCTION public.invest_api_create_caller(
  p_user_id uuid, p_name text, p_scopes text[], p_caller_public_key text)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_id uuid;
BEGIN
  IF p_user_id IS NULL OR p_name IS NULL OR p_scopes IS NULL OR p_caller_public_key IS NULL THEN
    RAISE EXCEPTION 'invalid caller';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = p_user_id) THEN
    RAISE EXCEPTION 'invalid caller';
  END IF;
  IF cardinality(p_scopes) = 0 OR NOT p_scopes <@ ARRAY['summary:read', 'journal:meta',
       'journal:append:plan', 'journal:append:sell_flag', 'journal:append:verdict',
       'journal:append:decision', 'view:planning:read', 'view:cashflow:read',
       'view:portfolio:read', 'view:tax:read']::text[] THEN
    RAISE EXCEPTION 'invalid scope';
  END IF;
  IF p_caller_public_key !~ '^[A-Za-z0-9+/]{43}=$' THEN
    RAISE EXCEPTION 'invalid public key';
  END IF;
  INSERT INTO public.invest_api_callers(user_id, name, scopes, x25519_public_key)
    VALUES (p_user_id, p_name, p_scopes, p_caller_public_key)
    RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

-- Add-only: never removes a scope, never touches a revoked or foreign caller, and never
-- changes an existing key's scopes. Returns false when nothing matched.
CREATE OR REPLACE FUNCTION public.invest_api_add_caller_scopes(
  p_user_id uuid, p_caller_id uuid, p_scopes text[])
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_changed integer;
BEGIN
  IF p_user_id IS NULL OR p_caller_id IS NULL OR p_scopes IS NULL
     OR cardinality(p_scopes) = 0 OR NOT p_scopes <@ ARRAY['summary:read', 'journal:meta',
       'journal:append:plan', 'journal:append:sell_flag', 'journal:append:verdict',
       'journal:append:decision', 'view:planning:read', 'view:cashflow:read',
       'view:portfolio:read', 'view:tax:read']::text[] THEN
    RAISE EXCEPTION 'invalid scope';
  END IF;
  UPDATE public.invest_api_callers c
    SET scopes = ARRAY(SELECT DISTINCT s FROM unnest(c.scopes || p_scopes) AS s ORDER BY s)
    WHERE c.id = p_caller_id AND c.user_id = p_user_id AND c.revoked_at IS NULL;
  GET DIAGNOSTICS v_changed = ROW_COUNT;
  RETURN v_changed > 0;
END;
$$;

REVOKE ALL ON FUNCTION
  public.invest_api_create_caller(uuid, text, text[], text),
  public.invest_api_add_caller_scopes(uuid, uuid, text[])
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  public.invest_api_create_caller(uuid, text, text[], text),
  public.invest_api_add_caller_scopes(uuid, uuid, text[])
TO service_role;

COMMIT;

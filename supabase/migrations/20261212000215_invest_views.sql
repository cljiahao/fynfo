-- Spec 215: sealed views. A view is a named JSON document sealed to one caller's X25519 key
-- in an unlocked session, served read-only at GET /api/v1/views/<name> to a key holding
-- view:<name>:read. Adds the first view, 'planning', its scope, and an add-only path for
-- granting new preset scopes to an existing caller (keys keep the scopes they were issued
-- with, so a new scope takes effect with the caller's next key).
--
-- Rollback (manual; needs a backup spec per constitution 6.3 before running in production):
--   DROP FUNCTION invest_api_publish_view, invest_api_get_view, invest_api_add_caller_scopes;
--   DROP TABLE invest_views; restore invest_api_revoke_caller and
--   invest_api_set_caller_public_key from 20261128000204; restore the scope CHECKs and
--   invest_api_create_caller from 20261129000206 (only once no row holds view:planning:read).
BEGIN;

ALTER TABLE public.invest_api_callers DROP CONSTRAINT IF EXISTS invest_api_callers_scopes_check;
ALTER TABLE public.invest_api_callers ADD CONSTRAINT invest_api_callers_scopes_check CHECK (
  cardinality(scopes) > 0
  AND scopes <@ ARRAY['summary:read', 'journal:meta', 'journal:append:plan',
                        'journal:append:sell_flag', 'journal:append:verdict',
                        'journal:append:decision', 'view:planning:read']::text[]
);

ALTER TABLE public.invest_api_keys DROP CONSTRAINT IF EXISTS invest_api_keys_scopes_check;
ALTER TABLE public.invest_api_keys ADD CONSTRAINT invest_api_keys_scopes_check CHECK (
  cardinality(scopes) > 0
  AND scopes <@ ARRAY['summary:read', 'journal:meta', 'journal:append:plan',
                        'journal:append:sell_flag', 'journal:append:verdict',
                        'journal:append:decision', 'view:planning:read']::text[]
);

CREATE TABLE public.invest_views (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  caller_id uuid NOT NULL REFERENCES public.invest_api_callers(id) ON DELETE CASCADE,
  view text NOT NULL CHECK (view IN ('planning')),
  sealed text NOT NULL CHECK (length(sealed) BETWEEN 1 AND 65536),
  published_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (caller_id, view)
);
CREATE INDEX idx_invest_views_user ON public.invest_views(user_id);

ALTER TABLE public.invest_views ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.invest_views FROM PUBLIC, anon, authenticated, service_role;
CREATE POLICY "No client access" ON public.invest_views
  FOR ALL TO authenticated, anon USING (false) WITH CHECK (false);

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
       'journal:append:decision', 'view:planning:read']::text[] THEN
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
CREATE FUNCTION public.invest_api_add_caller_scopes(
  p_user_id uuid, p_caller_id uuid, p_scopes text[])
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_changed integer;
BEGIN
  IF p_user_id IS NULL OR p_caller_id IS NULL OR p_scopes IS NULL
     OR cardinality(p_scopes) = 0 OR NOT p_scopes <@ ARRAY['summary:read', 'journal:meta',
       'journal:append:plan', 'journal:append:sell_flag', 'journal:append:verdict',
       'journal:append:decision', 'view:planning:read']::text[] THEN
    RAISE EXCEPTION 'invalid scope';
  END IF;
  UPDATE public.invest_api_callers c
    SET scopes = ARRAY(SELECT DISTINCT s FROM unnest(c.scopes || p_scopes) AS s ORDER BY s)
    WHERE c.id = p_caller_id AND c.user_id = p_user_id AND c.revoked_at IS NULL;
  GET DIAGNOSTICS v_changed = ROW_COUNT;
  RETURN v_changed > 0;
END;
$$;

CREATE FUNCTION public.invest_api_publish_view(
  p_user_id uuid, p_caller_id uuid, p_view text, p_sealed text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM 1 FROM public.invest_api_callers
    WHERE id = p_caller_id AND user_id = p_user_id AND revoked_at IS NULL
      AND ('view:' || p_view || ':read') = ANY (scopes);
  IF NOT FOUND THEN RAISE EXCEPTION 'invalid caller'; END IF;
  INSERT INTO public.invest_views(user_id, caller_id, view, sealed, published_at)
    VALUES (p_user_id, p_caller_id, p_view, p_sealed, now())
    ON CONFLICT (caller_id, view)
    DO UPDATE SET sealed = EXCLUDED.sealed, published_at = EXCLUDED.published_at;
END;
$$;

CREATE FUNCTION public.invest_api_get_view(p_caller_id uuid, p_view text)
RETURNS TABLE (sealed text, published_at timestamptz)
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  SELECT v.sealed, v.published_at FROM public.invest_views v
  JOIN public.invest_api_callers c ON c.id = v.caller_id
  WHERE v.caller_id = p_caller_id AND v.view = p_view AND c.revoked_at IS NULL;
$$;

-- Revoking a caller or replacing its sealing key now also deletes its views, in the same
-- transaction, so no ciphertext sealed to a retired key is served afterwards.
CREATE OR REPLACE FUNCTION public.invest_api_revoke_caller(p_user_id uuid, p_caller_id uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_changed integer;
BEGIN
  UPDATE public.invest_api_callers SET revoked_at = now()
    WHERE id = p_caller_id AND user_id = p_user_id AND revoked_at IS NULL;
  GET DIAGNOSTICS v_changed = ROW_COUNT;
  IF v_changed = 0 THEN RETURN false; END IF;
  UPDATE public.invest_api_keys SET revoked_at = now()
    WHERE caller_id = p_caller_id AND revoked_at IS NULL;
  DELETE FROM public.invest_summaries WHERE caller_id = p_caller_id;
  DELETE FROM public.invest_views WHERE caller_id = p_caller_id;
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.invest_api_set_caller_public_key(
  p_user_id uuid, p_caller_id uuid, p_key text)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_changed integer;
BEGIN
  IF p_key IS NULL OR p_key !~ '^[A-Za-z0-9+/]{43}=$' THEN
    RAISE EXCEPTION 'invalid public key';
  END IF;
  UPDATE public.invest_api_callers SET x25519_public_key = p_key
    WHERE id = p_caller_id AND user_id = p_user_id AND revoked_at IS NULL;
  GET DIAGNOSTICS v_changed = ROW_COUNT;
  IF v_changed = 0 THEN RETURN false; END IF;
  DELETE FROM public.invest_summaries WHERE caller_id = p_caller_id;
  DELETE FROM public.invest_views WHERE caller_id = p_caller_id;
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION
  public.invest_api_create_caller(uuid, text, text[], text),
  public.invest_api_add_caller_scopes(uuid, uuid, text[]),
  public.invest_api_publish_view(uuid, uuid, text, text),
  public.invest_api_get_view(uuid, text),
  public.invest_api_revoke_caller(uuid, uuid),
  public.invest_api_set_caller_public_key(uuid, uuid, text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  public.invest_api_create_caller(uuid, text, text[], text),
  public.invest_api_add_caller_scopes(uuid, uuid, text[]),
  public.invest_api_publish_view(uuid, uuid, text, text),
  public.invest_api_get_view(uuid, text),
  public.invest_api_revoke_caller(uuid, uuid),
  public.invest_api_set_caller_public_key(uuid, uuid, text)
TO service_role;

COMMIT;

-- Adds the 'decision' journal event and its scope so the Atlas caller can log buy/sell/hold
-- decisions. Existing callers and keys keep the scopes they were created with; re-register
-- Atlas, or run the UPDATEs in the PR description, to grant the new scope.
BEGIN;

ALTER TABLE public.invest_api_callers DROP CONSTRAINT IF EXISTS invest_api_callers_scopes_check;
ALTER TABLE public.invest_api_callers ADD CONSTRAINT invest_api_callers_scopes_check CHECK (
  cardinality(scopes) > 0
  AND scopes <@ ARRAY['summary:read', 'journal:meta', 'journal:append:plan',
                        'journal:append:sell_flag', 'journal:append:verdict',
                        'journal:append:decision']::text[]
);

ALTER TABLE public.invest_api_keys DROP CONSTRAINT IF EXISTS invest_api_keys_scopes_check;
ALTER TABLE public.invest_api_keys ADD CONSTRAINT invest_api_keys_scopes_check CHECK (
  cardinality(scopes) > 0
  AND scopes <@ ARRAY['summary:read', 'journal:meta', 'journal:append:plan',
                        'journal:append:sell_flag', 'journal:append:verdict',
                        'journal:append:decision']::text[]
);

ALTER TABLE public.invest_journal DROP CONSTRAINT IF EXISTS invest_journal_event_type_check;
ALTER TABLE public.invest_journal ADD CONSTRAINT invest_journal_event_type_check
  CHECK (event_type IN ('plan', 'sell_flag', 'verdict', 'decision'));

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
       'journal:append:decision']::text[] THEN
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

COMMIT;

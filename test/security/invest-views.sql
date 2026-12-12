-- Spec 215. Disposable fixture only; run with psql ON_ERROR_STOP=1 after the invest_views migration.
BEGIN;
INSERT INTO auth.users(id) VALUES
 ('a5000000-0000-0000-0000-000000000001'),
 ('a5000000-0000-0000-0000-000000000002');

SET LOCAL ROLE service_role;
DO $$
DECLARE
  u1 constant uuid := 'a5000000-0000-0000-0000-000000000001';
  u2 constant uuid := 'a5000000-0000-0000-0000-000000000002';
  k constant text := repeat('A',43) || '=';
  atlas uuid;
  ballast uuid;
  foreign_caller uuid;
  v_key uuid;
BEGIN
  atlas := public.invest_api_create_caller(u1, 'atlas',
    ARRAY['summary:read','journal:meta','journal:append:decision'], k);
  ballast := public.invest_api_create_caller(u1, 'ballast', ARRAY['summary:read'], k);
  foreign_caller := public.invest_api_create_caller(u2, 'atlas', ARRAY['view:planning:read'], k);
  SELECT a.key_id INTO v_key FROM public.invest_api_add_key(u1, atlas, repeat('B',43) || '=') a;

  -- The new scope is accepted at create time; unknown view scopes are not.
  BEGIN
    PERFORM public.invest_api_create_caller(u1, 'other', ARRAY['view:secret:read'], k);
    RAISE EXCEPTION 'REGRESSION: unknown view scope accepted';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'invalid scope' THEN RAISE; END IF;
  END;

  -- Publishing needs the view scope.
  BEGIN
    PERFORM public.invest_api_publish_view(u1, atlas, 'planning', 'sealed-a');
    RAISE EXCEPTION 'REGRESSION: view published without its scope';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'invalid caller' THEN RAISE; END IF;
  END;

  -- add_caller_scopes: foreign user, revoked caller and unknown scopes are refused.
  IF public.invest_api_add_caller_scopes(u2, atlas, ARRAY['view:planning:read']) THEN
    RAISE EXCEPTION 'REGRESSION: add_caller_scopes crossed users';
  END IF;
  BEGIN
    PERFORM public.invest_api_add_caller_scopes(u1, atlas, ARRAY['admin']);
    RAISE EXCEPTION 'REGRESSION: add_caller_scopes accepted an unknown scope';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'invalid scope' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.invest_api_add_caller_scopes(u1, atlas, ARRAY[]::text[]);
    RAISE EXCEPTION 'REGRESSION: add_caller_scopes accepted no scopes';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'invalid scope' THEN RAISE; END IF;
  END;
  IF NOT public.invest_api_add_caller_scopes(u1, atlas, ARRAY['view:planning:read','summary:read']) THEN
    RAISE EXCEPTION 'REGRESSION: owner add_caller_scopes returned false';
  END IF;
  -- Existing keys keep the scopes they were issued with.
  IF (SELECT scopes FROM public.invest_api_authenticate(v_key)) @> ARRAY['view:planning:read'] THEN
    RAISE EXCEPTION 'REGRESSION: an existing key gained a scope';
  END IF;
  SELECT a.key_id INTO v_key FROM public.invest_api_add_key(u1, atlas, repeat('C',43) || '=') a;
  IF (SELECT scopes FROM public.invest_api_authenticate(v_key))
     <> ARRAY['journal:append:decision','journal:meta','summary:read','view:planning:read'] THEN
    RAISE EXCEPTION 'REGRESSION: add_caller_scopes did not add exactly once, or a new key did not inherit it';
  END IF;

  -- publish/get: owner only, per caller, unknown view names rejected.
  PERFORM public.invest_api_publish_view(u1, atlas, 'planning', 'sealed-a');
  PERFORM public.invest_api_publish_view(u1, atlas, 'planning', 'sealed-b');
  IF (SELECT sealed FROM public.invest_api_get_view(atlas, 'planning')) <> 'sealed-b' THEN
    RAISE EXCEPTION 'REGRESSION: republish did not replace the view';
  END IF;
  BEGIN
    PERFORM public.invest_api_publish_view(u2, atlas, 'planning', 'sealed-x');
    RAISE EXCEPTION 'REGRESSION: publish_view crossed users';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'invalid caller' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.invest_api_publish_view(u1, ballast, 'planning', 'sealed-x');
    RAISE EXCEPTION 'REGRESSION: publish_view to a caller without the scope';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'invalid caller' THEN RAISE; END IF;
  END;
  IF EXISTS (SELECT 1 FROM public.invest_api_get_view(foreign_caller, 'planning'))
     OR EXISTS (SELECT 1 FROM public.invest_api_get_view(atlas, 'cashflow')) THEN
    RAISE EXCEPTION 'REGRESSION: get_view returned a row it should not';
  END IF;

  -- A new sealing key deletes the views sealed to the old one.
  IF NOT public.invest_api_set_caller_public_key(u1, atlas, repeat('D',43) || '=') THEN
    RAISE EXCEPTION 'REGRESSION: owner set_caller_public_key returned false';
  END IF;
  IF EXISTS (SELECT 1 FROM public.invest_api_get_view(atlas, 'planning')) THEN
    RAISE EXCEPTION 'REGRESSION: view survived a sealing key change';
  END IF;

  -- Revoking deletes views and blocks publishing and adding scopes.
  PERFORM public.invest_api_publish_view(u1, atlas, 'planning', 'sealed-c');
  IF NOT public.invest_api_revoke_caller(u1, atlas) THEN
    RAISE EXCEPTION 'REGRESSION: owner revoke_caller returned false';
  END IF;
  BEGIN
    PERFORM public.invest_api_publish_view(u1, atlas, 'planning', 'sealed-d');
    RAISE EXCEPTION 'REGRESSION: revoked caller view published';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'invalid caller' THEN RAISE; END IF;
  END;
  IF public.invest_api_add_caller_scopes(u1, atlas, ARRAY['summary:read']) THEN
    RAISE EXCEPTION 'REGRESSION: add_caller_scopes changed a revoked caller';
  END IF;
END;
$$;
RESET ROLE;

-- service_role has no table grants, so the row-level checks run as the fixture owner.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.invest_views v JOIN public.invest_api_callers c ON c.id = v.caller_id
             WHERE c.user_id = 'a5000000-0000-0000-0000-000000000001' AND c.name = 'atlas') THEN
    RAISE EXCEPTION 'REGRESSION: revoked caller view not deleted';
  END IF;
  IF (SELECT scopes FROM public.invest_api_callers
      WHERE user_id = 'a5000000-0000-0000-0000-000000000001' AND name = 'ballast')
     <> ARRAY['summary:read'] THEN
    RAISE EXCEPTION 'REGRESSION: another caller scopes changed';
  END IF;
END;
$$;

-- Clients can neither read views nor call the view RPCs.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','a5000000-0000-0000-0000-000000000002',true);
DO $$
BEGIN
  BEGIN
    PERFORM count(*) FROM public.invest_views;
    RAISE EXCEPTION 'REGRESSION: authenticated read invest_views';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.invest_api_get_view('a5100000-0000-0000-0000-000000000001', 'planning');
    RAISE EXCEPTION 'REGRESSION: authenticated called get_view';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.invest_api_add_caller_scopes(
      'a5000000-0000-0000-0000-000000000002', 'a5100000-0000-0000-0000-000000000001',
      ARRAY['summary:read']);
    RAISE EXCEPTION 'REGRESSION: authenticated called add_caller_scopes';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END;
$$;
RESET ROLE;
ROLLBACK;

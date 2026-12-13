-- Disposable fixture only; run with psql ON_ERROR_STOP=1 after the tax view migration.
BEGIN;
INSERT INTO auth.users(id) VALUES
 ('a8000000-0000-0000-0000-000000000001'),
 ('a8000000-0000-0000-0000-000000000002');

SET LOCAL ROLE service_role;
DO $$
DECLARE
  u1 constant uuid := 'a8000000-0000-0000-0000-000000000001';
  u2 constant uuid := 'a8000000-0000-0000-0000-000000000002';
  k constant text := repeat('A',43) || '=';
  atlas uuid;
  planner uuid;
  full_caller uuid;
  v_key uuid;
BEGIN
  -- The new scope is accepted at create time.
  full_caller := public.invest_api_create_caller(u1, 'full',
    ARRAY['summary:read','view:planning:read','view:cashflow:read','view:portfolio:read',
          'view:tax:read'], k);
  planner := public.invest_api_create_caller(u1, 'planner',
    ARRAY['view:planning:read','view:cashflow:read','view:portfolio:read'], k);
  atlas := public.invest_api_create_caller(u1, 'atlas',
    ARRAY['summary:read','journal:meta','journal:append:decision','view:planning:read',
          'view:cashflow:read','view:portfolio:read'], k);
  BEGIN
    PERFORM public.invest_api_create_caller(u1, 'other', ARRAY['view:unknown:read'], k);
    RAISE EXCEPTION 'REGRESSION: unknown view scope accepted';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'invalid scope' THEN RAISE; END IF;
  END;

  -- Publishing tax needs view:tax:read; the other view scopes are not enough.
  BEGIN
    PERFORM public.invest_api_publish_view(u1, planner, 'tax', 'sealed-x');
    RAISE EXCEPTION 'REGRESSION: tax published without its scope';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'invalid caller' THEN RAISE; END IF;
  END;
  PERFORM public.invest_api_publish_view(u1, full_caller, 'tax', 'sealed-t');
  PERFORM public.invest_api_publish_view(u1, full_caller, 'portfolio', 'sealed-o');
  PERFORM public.invest_api_publish_view(u1, full_caller, 'cashflow', 'sealed-c');
  PERFORM public.invest_api_publish_view(u1, full_caller, 'planning', 'sealed-p');
  IF (SELECT sealed FROM public.invest_api_get_view(full_caller, 'tax')) <> 'sealed-t'
     OR (SELECT sealed FROM public.invest_api_get_view(full_caller, 'portfolio')) <> 'sealed-o'
     OR (SELECT sealed FROM public.invest_api_get_view(full_caller, 'cashflow')) <> 'sealed-c'
     OR (SELECT sealed FROM public.invest_api_get_view(full_caller, 'planning')) <> 'sealed-p' THEN
    RAISE EXCEPTION 'REGRESSION: tax, portfolio, cashflow and planning rows are not independent';
  END IF;
  -- A scope that matches no view name still has no table to land in.
  BEGIN
    PERFORM public.invest_api_publish_view(u1, full_caller, 'unknown', 'sealed-x');
    RAISE EXCEPTION 'REGRESSION: unknown view published';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'invalid caller' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.invest_api_publish_view(u2, full_caller, 'tax', 'sealed-x');
    RAISE EXCEPTION 'REGRESSION: tax publish crossed users';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'invalid caller' THEN RAISE; END IF;
  END;

  -- Upgrading the earlier atlas preset adds the scope; old keys keep theirs, new keys inherit it.
  SELECT a.key_id INTO v_key FROM public.invest_api_add_key(u1, atlas, repeat('B',43) || '=') a;
  IF NOT public.invest_api_add_caller_scopes(u1, atlas, ARRAY['view:tax:read']) THEN
    RAISE EXCEPTION 'REGRESSION: owner add_caller_scopes returned false';
  END IF;
  IF (SELECT scopes FROM public.invest_api_authenticate(v_key)) @> ARRAY['view:tax:read'] THEN
    RAISE EXCEPTION 'REGRESSION: an existing key gained the tax scope';
  END IF;
  SELECT a.key_id INTO v_key FROM public.invest_api_add_key(u1, atlas, repeat('C',43) || '=') a;
  IF NOT (SELECT scopes FROM public.invest_api_authenticate(v_key)) @> ARRAY['view:tax:read'] THEN
    RAISE EXCEPTION 'REGRESSION: a new key did not inherit the tax scope';
  END IF;
  PERFORM public.invest_api_publish_view(u1, atlas, 'tax', 'sealed-a');

  -- Revoking deletes the tax view too.
  IF NOT public.invest_api_revoke_caller(u1, full_caller) THEN
    RAISE EXCEPTION 'REGRESSION: owner revoke_caller returned false';
  END IF;
  IF EXISTS (SELECT 1 FROM public.invest_api_get_view(full_caller, 'tax')) THEN
    RAISE EXCEPTION 'REGRESSION: revoked caller tax view served';
  END IF;
END;
$$;
RESET ROLE;

-- service_role has no table grants, so the row-level checks run as the fixture owner.
DO $$
DECLARE
  u1 constant uuid := 'a8000000-0000-0000-0000-000000000001';
  planner uuid;
BEGIN
  IF EXISTS (SELECT 1 FROM public.invest_views v JOIN public.invest_api_callers c ON c.id = v.caller_id
             WHERE c.user_id = u1 AND c.name = 'full') THEN
    RAISE EXCEPTION 'REGRESSION: revoked caller views not deleted';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.invest_views v JOIN public.invest_api_callers c ON c.id = v.caller_id
                 WHERE c.user_id = u1 AND c.name = 'atlas' AND v.view = 'tax') THEN
    RAISE EXCEPTION 'REGRESSION: upgraded atlas tax view missing';
  END IF;
  SELECT id INTO planner FROM public.invest_api_callers WHERE user_id = u1 AND name = 'planner';
  -- The view CHECK accepts the four names and nothing else.
  BEGIN
    INSERT INTO public.invest_views(user_id, caller_id, view, sealed)
      VALUES (u1, planner, 'unknown', 'sealed-x');
    RAISE EXCEPTION 'REGRESSION: view CHECK accepted an unknown view';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  INSERT INTO public.invest_views(user_id, caller_id, view, sealed)
    VALUES (u1, planner, 'tax', 'sealed-v'), (u1, planner, 'portfolio', 'sealed-w'),
           (u1, planner, 'cashflow', 'sealed-y'), (u1, planner, 'planning', 'sealed-z');
  -- Both scope CHECKs accept the new scope and still refuse unknown ones.
  UPDATE public.invest_api_callers SET scopes = ARRAY['view:tax:read'] WHERE id = planner;
  UPDATE public.invest_api_keys SET scopes = ARRAY['view:tax:read']
    WHERE caller_id = (SELECT id FROM public.invest_api_callers WHERE user_id = u1 AND name = 'atlas');
  BEGIN
    UPDATE public.invest_api_callers SET scopes = ARRAY['view:unknown:read'] WHERE id = planner;
    RAISE EXCEPTION 'REGRESSION: callers scope CHECK accepted an unknown scope';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    UPDATE public.invest_api_keys SET scopes = ARRAY['view:unknown:read']
      WHERE caller_id = (SELECT id FROM public.invest_api_callers WHERE user_id = u1 AND name = 'atlas');
    RAISE EXCEPTION 'REGRESSION: keys scope CHECK accepted an unknown scope';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END;
$$;

-- Clients still cannot read views or call the widened RPCs.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','a8000000-0000-0000-0000-000000000002',true);
DO $$
BEGIN
  BEGIN
    PERFORM count(*) FROM public.invest_views;
    RAISE EXCEPTION 'REGRESSION: authenticated read invest_views';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.invest_api_add_caller_scopes(
      'a8000000-0000-0000-0000-000000000002', 'a8100000-0000-0000-0000-000000000001',
      ARRAY['view:tax:read']);
    RAISE EXCEPTION 'REGRESSION: authenticated called add_caller_scopes';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.invest_api_create_caller(
      'a8000000-0000-0000-0000-000000000002', 'x', ARRAY['view:tax:read'],
      repeat('A',43) || '=');
    RAISE EXCEPTION 'REGRESSION: authenticated called create_caller';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END;
$$;
RESET ROLE;
ROLLBACK;

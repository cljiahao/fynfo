-- Spec 209 Part A: atomic restore of an encrypted backup into an empty personal
-- vault. The server action sends rows already encrypted under the live DEK; this
-- function only places them, in one transaction, under auth.uid() ownership.
-- Household data is not part of a backup and is never touched here.
BEGIN;

CREATE OR REPLACE FUNCTION public.restore_personal_data(p_payload jsonb)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  v_user uuid := auth.uid();
  v_key text;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'unauthorized' USING ERRCODE = '42501'; END IF;
  IF pg_catalog.jsonb_typeof(p_payload) IS DISTINCT FROM 'object'
    OR pg_catalog.octet_length(p_payload::text) > 33554432
  THEN RAISE EXCEPTION 'invalid restore payload' USING ERRCODE = '22023'; END IF;

  FOREACH v_key IN ARRAY ARRAY['snapshots','expenses','salary','tax_reliefs','trades','dividends','scenarios'] LOOP
    IF pg_catalog.jsonb_typeof(p_payload->v_key) IS DISTINCT FROM 'array'
      OR pg_catalog.jsonb_array_length(p_payload->v_key) > 10000
      OR EXISTS (
        SELECT 1 FROM pg_catalog.jsonb_array_elements(p_payload->v_key) AS e
        WHERE pg_catalog.jsonb_typeof(e) IS DISTINCT FROM 'object'
      )
    THEN RAISE EXCEPTION 'invalid restore payload' USING ERRCODE = '22023'; END IF;
  END LOOP;
  IF pg_catalog.jsonb_array_length(p_payload->'scenarios') > 10
    OR pg_catalog.jsonb_typeof(p_payload->'profile') NOT IN ('object','null')
    OR pg_catalog.jsonb_typeof(p_payload->'planner') NOT IN ('object','null')
    OR pg_catalog.jsonb_typeof(p_payload->'merchant_rulebook') NOT IN ('object','null')
    OR pg_catalog.jsonb_typeof(p_payload->'recurring_rulebook') NOT IN ('object','null')
  THEN RAISE EXCEPTION 'invalid restore payload' USING ERRCODE = '22023'; END IF;

  -- Serialize concurrent restores for one user so the emptiness check below
  -- cannot be raced by a second restore.
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_user::text, 209));

  -- users_profile and planner_settings are singletons that exist by default, so
  -- they do not count as personal data and are overwritten instead.
  IF EXISTS (SELECT 1 FROM public.monthly_snapshots WHERE user_id = v_user)
    OR EXISTS (SELECT 1 FROM public.expense_records WHERE user_id = v_user)
    OR EXISTS (SELECT 1 FROM public.salary_records WHERE user_id = v_user)
    OR EXISTS (SELECT 1 FROM public.salary_income_lines WHERE user_id = v_user)
    OR EXISTS (SELECT 1 FROM public.tax_relief_entries WHERE user_id = v_user)
    OR EXISTS (SELECT 1 FROM public.equity_trades WHERE user_id = v_user)
    OR EXISTS (SELECT 1 FROM public.equity_dividends WHERE user_id = v_user)
    OR EXISTS (SELECT 1 FROM public.personal_planning_scenarios WHERE user_id = v_user)
    OR EXISTS (SELECT 1 FROM public.personal_merchant_rulebooks WHERE user_id = v_user)
    OR EXISTS (SELECT 1 FROM public.personal_recurring_rulebooks WHERE user_id = v_user)
  THEN RAISE EXCEPTION 'vault not empty' USING ERRCODE = '55000'; END IF;

  IF pg_catalog.jsonb_typeof(p_payload->'profile') = 'object' THEN
    UPDATE public.users_profile SET
      birth_year = (p_payload->'profile'->>'birth_year')::integer,
      is_nsman = (p_payload->'profile'->>'is_nsman')::boolean,
      residency_status = p_payload->'profile'->>'residency_status',
      updated_at = pg_catalog.now()
    WHERE id = v_user;
  END IF;

  IF pg_catalog.jsonb_typeof(p_payload->'planner') = 'object' THEN
    INSERT INTO public.planner_settings(
      id, user_id, emergency_months, war_chest_months, tithe_enabled, tithe_pct,
      allowance_enabled, allowance_pct, household_horizon_months, expense_buffer_pct,
      freedom_real_return_pct, freedom_withdrawal_rate_pct, freedom_target_year,
      insurance_pct, dividend_spend_threshold_pct, dividend_spend_share_pct)
    SELECT pg_catalog.gen_random_uuid()::text, v_user, r.emergency_months, r.war_chest_months,
      r.tithe_enabled, r.tithe_pct, r.allowance_enabled, r.allowance_pct,
      coalesce(r.household_horizon_months, 24),
      coalesce(r.expense_buffer_pct, 0),
      r.freedom_real_return_pct, r.freedom_withdrawal_rate_pct, r.freedom_target_year,
      r.insurance_pct, r.dividend_spend_threshold_pct, r.dividend_spend_share_pct
    FROM pg_catalog.jsonb_to_record(p_payload->'planner') AS r(
      emergency_months integer, war_chest_months integer, tithe_enabled boolean,
      tithe_pct integer, allowance_enabled boolean, allowance_pct integer,
      household_horizon_months integer, expense_buffer_pct numeric,
      freedom_real_return_pct numeric, freedom_withdrawal_rate_pct numeric,
      freedom_target_year integer, insurance_pct numeric,
      dividend_spend_threshold_pct numeric, dividend_spend_share_pct numeric)
    ON CONFLICT (user_id) DO UPDATE SET
      emergency_months = EXCLUDED.emergency_months,
      war_chest_months = EXCLUDED.war_chest_months,
      tithe_enabled = EXCLUDED.tithe_enabled,
      tithe_pct = EXCLUDED.tithe_pct,
      allowance_enabled = EXCLUDED.allowance_enabled,
      allowance_pct = EXCLUDED.allowance_pct,
      household_horizon_months = EXCLUDED.household_horizon_months,
      expense_buffer_pct = EXCLUDED.expense_buffer_pct,
      freedom_real_return_pct = EXCLUDED.freedom_real_return_pct,
      freedom_withdrawal_rate_pct = EXCLUDED.freedom_withdrawal_rate_pct,
      freedom_target_year = EXCLUDED.freedom_target_year,
      insurance_pct = EXCLUDED.insurance_pct,
      dividend_spend_threshold_pct = EXCLUDED.dividend_spend_threshold_pct,
      dividend_spend_share_pct = EXCLUDED.dividend_spend_share_pct,
      updated_at = pg_catalog.now();
  END IF;

  INSERT INTO public.monthly_snapshots(id, user_id, month, revision)
    SELECT s->>'id', v_user, s->>'month', 1
    FROM pg_catalog.jsonb_array_elements(p_payload->'snapshots') AS s;
  INSERT INTO public.asset_entries(id, snapshot_id, category, account, amount)
    SELECT e->>'id', s->>'id', e->>'category', e->>'account', e->>'amount'
    FROM pg_catalog.jsonb_array_elements(p_payload->'snapshots') AS s,
      pg_catalog.jsonb_array_elements(s->'entries') AS e;

  INSERT INTO public.expense_records(id, user_id, date, type, item, info, amount, split_type, kind)
    SELECT x->>'id', v_user, (x->>'date')::timestamptz, x->>'type', x->>'item', x->>'info',
      x->>'amount', x->>'split_type', x->>'kind'
    FROM pg_catalog.jsonb_array_elements(p_payload->'expenses') AS x;
  INSERT INTO public.expense_splits(id, expense_id, person, amount, settled)
    SELECT s->>'id', x->>'id', s->>'person', s->>'amount', (s->>'settled')::boolean
    FROM pg_catalog.jsonb_array_elements(p_payload->'expenses') AS x,
      pg_catalog.jsonb_array_elements(x->'splits') AS s;

  INSERT INTO public.salary_records(id, user_id, month, salary, bonus)
    SELECT pg_catalog.gen_random_uuid()::text, v_user, m->>'month', m->>'salary', m->>'bonus'
    FROM pg_catalog.jsonb_array_elements(p_payload->'salary') AS m;
  INSERT INTO public.salary_income_lines(id, user_id, month, type, label, amount, position)
    SELECT l->>'id', v_user, m->>'month', l->>'type', l->>'label', l->>'amount', (l->>'position')::integer
    FROM pg_catalog.jsonb_array_elements(p_payload->'salary') AS m,
      pg_catalog.jsonb_array_elements(m->'lines') AS l;

  INSERT INTO public.tax_relief_entries(id, user_id, year, relief_key, amount)
    SELECT t->>'id', v_user, (t->>'year')::integer, t->>'relief_key', t->>'amount'
    FROM pg_catalog.jsonb_array_elements(p_payload->'tax_reliefs') AS t;

  INSERT INTO public.equity_trades(id, user_id, date, broker, ticker, action, shares, price, fees, is_cdp, is_po)
    SELECT t->>'id', v_user, (t->>'date')::timestamptz, t->>'broker', t->>'ticker', t->>'action',
      t->>'shares', t->>'price', t->>'fees', (t->>'is_cdp')::boolean, (t->>'is_po')::boolean
    FROM pg_catalog.jsonb_array_elements(p_payload->'trades') AS t;

  INSERT INTO public.equity_dividends(id, user_id, ticker, amount, currency, date)
    SELECT d->>'id', v_user, d->>'ticker', d->>'amount', d->>'currency', (d->>'date')::date
    FROM pg_catalog.jsonb_array_elements(p_payload->'dividends') AS d;

  INSERT INTO public.personal_planning_scenarios(
      id, creation_request_id, user_id, slot, payload, revision, created_at, updated_at)
    SELECT (s->>'id')::uuid, (s->>'creation_request_id')::uuid, v_user,
      (s->>'slot')::smallint, s->>'payload', (s->>'revision')::bigint,
      (s->>'created_at')::timestamptz, (s->>'updated_at')::timestamptz
    FROM pg_catalog.jsonb_array_elements(p_payload->'scenarios') AS s;

  -- The rulebook tables have no direct INSERT grant; their definer RPCs enforce
  -- ownership and size, so restore reuses them rather than widening grants.
  IF pg_catalog.jsonb_typeof(p_payload->'merchant_rulebook') = 'object' THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.compare_save_personal_merchant_rulebook(
        (p_payload->'merchant_rulebook'->>'id')::uuid, 0,
        p_payload->'merchant_rulebook'->>'payload') AS r WHERE r.status = 'SAVED')
    THEN RAISE EXCEPTION 'restore failed' USING ERRCODE = '22023'; END IF;
  END IF;
  IF pg_catalog.jsonb_typeof(p_payload->'recurring_rulebook') = 'object' THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.compare_save_personal_recurring_rulebook(
        (p_payload->'recurring_rulebook'->>'id')::uuid, 0,
        p_payload->'recurring_rulebook'->>'payload') AS r WHERE r.status = 'SAVED')
    THEN RAISE EXCEPTION 'restore failed' USING ERRCODE = '22023'; END IF;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.restore_personal_data(jsonb) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.restore_personal_data(jsonb) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;

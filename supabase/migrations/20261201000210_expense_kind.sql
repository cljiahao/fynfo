-- Spec 210: optional encrypted ledger kind; NULL reads as a plain expense.
BEGIN;

ALTER TABLE public.expense_records ADD COLUMN IF NOT EXISTS kind text;

CREATE OR REPLACE FUNCTION public.replace_expense_record(p_record jsonb, p_splits jsonb)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  v_user uuid := auth.uid();
  v_parent text;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'unauthorized' USING ERRCODE = '42501'; END IF;
  IF pg_catalog.jsonb_typeof(p_record) IS DISTINCT FROM 'object'
    OR pg_catalog.jsonb_typeof(p_splits) IS DISTINCT FROM 'array'
  THEN RAISE EXCEPTION 'invalid expense' USING ERRCODE = '22023'; END IF;
  IF pg_catalog.octet_length(p_record::text) > 1048576
    OR EXISTS (
      SELECT 1 FROM (VALUES ('id'),('date'),('type'),('item'),('info'),('amount'),('split_type')) AS k(name)
      WHERE pg_catalog.jsonb_typeof(p_record->k.name) IS DISTINCT FROM 'string'
    ) OR pg_catalog.length(p_record->>'id') NOT BETWEEN 1 AND 200
    OR pg_catalog.length(p_record->>'amount') = 0
    OR p_record->>'date' !~ '^\d{4}-\d{2}-\d{2}T'
    OR p_record->>'type' NOT IN ('bills','charity','electronics','entertainment','food_drink','gift','groceries','health','insurance','other','shopping','subscriptions','transport','travel')
    OR p_record->>'split_type' NOT IN ('self','shared')
    OR (p_record ? 'kind' AND pg_catalog.jsonb_typeof(p_record->'kind') NOT IN ('string','null'))
    OR pg_catalog.jsonb_array_length(p_splits) > 5000
    OR pg_catalog.octet_length(p_splits::text) > 1048576
    OR (p_record->>'split_type' = 'self' AND pg_catalog.jsonb_array_length(p_splits) <> 0)
    OR EXISTS (
      SELECT 1 FROM pg_catalog.jsonb_array_elements(p_splits) AS s
      WHERE pg_catalog.jsonb_typeof(s) IS DISTINCT FROM 'object'
        OR pg_catalog.jsonb_typeof(s->'id') IS DISTINCT FROM 'string'
        OR pg_catalog.length(s->>'id') NOT BETWEEN 1 AND 200
        OR pg_catalog.jsonb_typeof(s->'person') IS DISTINCT FROM 'string'
        OR pg_catalog.length(s->>'person') = 0
        OR pg_catalog.jsonb_typeof(s->'amount') IS DISTINCT FROM 'string'
        OR pg_catalog.length(s->>'amount') = 0
        OR pg_catalog.jsonb_typeof(s->'settled') IS DISTINCT FROM 'boolean'
    ) OR EXISTS (
      SELECT 1 FROM pg_catalog.jsonb_array_elements(p_splits) AS s
      GROUP BY s->>'id' HAVING pg_catalog.count(*) > 1
    ) THEN RAISE EXCEPTION 'invalid expense fields' USING ERRCODE = '22023'; END IF;

  INSERT INTO public.expense_records(id, user_id, date, type, item, info, amount, split_type, kind)
    VALUES (p_record->>'id', v_user, (p_record->>'date')::timestamptz,
      p_record->>'type', p_record->>'item', p_record->>'info', p_record->>'amount', p_record->>'split_type',
      p_record->>'kind')
    ON CONFLICT (id) DO UPDATE SET date = EXCLUDED.date, type = EXCLUDED.type,
      item = EXCLUDED.item, info = EXCLUDED.info, amount = EXCLUDED.amount,
      split_type = EXCLUDED.split_type, kind = EXCLUDED.kind, updated_at = pg_catalog.now()
    RETURNING id INTO v_parent;
  DELETE FROM public.expense_splits WHERE expense_id = v_parent;
  INSERT INTO public.expense_splits(id, expense_id, person, amount, settled)
    SELECT s->>'id', v_parent, s->>'person', s->>'amount', (s->>'settled')::boolean
    FROM pg_catalog.jsonb_array_elements(p_splits) AS s;
END;
$$;

REVOKE ALL ON FUNCTION public.replace_expense_record(jsonb,jsonb) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.replace_expense_record(jsonb,jsonb) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;

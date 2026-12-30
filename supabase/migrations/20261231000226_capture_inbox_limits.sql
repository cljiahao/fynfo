-- Lets taps wait out a long absence. CREATE OR REPLACE keeps the existing grants.
CREATE OR REPLACE FUNCTION public.capture_ingest(p_key_id uuid, p_dedupe_tag text, p_sealed text)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_user uuid;
  v_held text;
BEGIN
  SELECT user_id INTO v_user FROM public.expense_capture_keys WHERE id = p_key_id;
  IF v_user IS NULL THEN RETURN 'revoked'; END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_user::text, 233));
  -- The key row is locked before any inbox row, the same order a vault reset deletes them in.
  PERFORM 1 FROM public.expense_capture_keys
    WHERE id = p_key_id AND revoked_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RETURN 'revoked'; END IF;

  DELETE FROM public.expense_capture_inbox WHERE user_id = v_user
    AND received_at < pg_catalog.now() - interval '365 days';
  IF (SELECT pg_catalog.count(*) FROM public.expense_capture_inbox WHERE user_id = v_user) >= 1000
  THEN RETURN 'full'; END IF;
  IF EXISTS (SELECT 1 FROM public.expense_capture_inbox
    WHERE user_id = v_user AND dedupe_tag = p_dedupe_tag)
  THEN v_held := 'possible-duplicate'; END IF;

  INSERT INTO public.expense_capture_inbox (user_id, key_id, sealed, dedupe_tag, held_reason)
    VALUES (v_user, p_key_id, p_sealed, p_dedupe_tag, v_held);
  UPDATE public.expense_capture_keys SET last_used_at = pg_catalog.now() WHERE id = p_key_id;
  RETURN 'stored';
END;
$$;

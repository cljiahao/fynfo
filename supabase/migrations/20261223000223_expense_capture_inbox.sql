-- Spec 233: background Apple Pay capture. A write-only capture key appends sealed rows through
-- service_role RPCs; no role that carries a user session can write any of these tables.
BEGIN;

CREATE TABLE public.expense_capture_keypairs (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  public_key text NOT NULL CHECK (public_key ~ '^[A-Za-z0-9+/]{43}=$'),
  wrapped_private_key text NOT NULL CHECK (length(wrapped_private_key) BETWEEN 1 AND 512),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.expense_capture_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  key_hash text NOT NULL UNIQUE CHECK (key_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
CREATE INDEX expense_capture_keys_user_idx ON public.expense_capture_keys (user_id);

CREATE TABLE public.expense_capture_inbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  key_id uuid NOT NULL REFERENCES public.expense_capture_keys(id) ON DELETE CASCADE,
  sealed text NOT NULL CHECK (length(sealed) BETWEEN 1 AND 4096),
  dedupe_tag text NOT NULL CHECK (dedupe_tag ~ '^[0-9a-f]{64}$'),
  held_reason text CHECK (held_reason IN ('needs-amount', 'possible-duplicate', 'unreadable')),
  received_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX expense_capture_inbox_user_idx
  ON public.expense_capture_inbox (user_id, received_at);

ALTER TABLE public.expense_capture_keypairs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expense_capture_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expense_capture_inbox ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.expense_capture_keypairs, public.expense_capture_keys,
  public.expense_capture_inbox FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.expense_capture_keypairs, public.expense_capture_inbox TO authenticated;
-- Column grant: the key hash never leaves the database.
GRANT SELECT (id, user_id, created_at, last_used_at, revoked_at)
  ON public.expense_capture_keys TO authenticated;

CREATE POLICY "Owner reads capture keypair" ON public.expense_capture_keypairs
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
CREATE POLICY "Owner reads capture keys" ON public.expense_capture_keys
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
CREATE POLICY "Owner reads capture inbox" ON public.expense_capture_inbox
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));

-- FOR SHARE makes a concurrent vault reset wait, so its trigger removes whatever the caller
-- creates. The reset trigger must therefore never take the per-user advisory lock (deadlock).
CREATE FUNCTION public.capture_canary_matches(p_user_id uuid, p_vault_check text)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_current text;
BEGIN
  SELECT vault_check_v2 INTO v_current FROM public.users_profile WHERE id = p_user_id FOR SHARE;
  RETURN v_current IS NOT NULL AND v_current IS NOT DISTINCT FROM p_vault_check;
END;
$$;

CREATE FUNCTION public.capture_authenticate(p_key_hash text)
RETURNS TABLE (key_id uuid, public_key text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT k.id, p.public_key
  FROM public.expense_capture_keys AS k
  JOIN public.expense_capture_keypairs AS p ON p.user_id = k.user_id
  WHERE k.key_hash = p_key_hash AND k.revoked_at IS NULL;
$$;

CREATE FUNCTION public.capture_ingest(p_key_id uuid, p_dedupe_tag text, p_sealed text)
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
    AND received_at < pg_catalog.now() - interval '90 days';
  IF (SELECT pg_catalog.count(*) FROM public.expense_capture_inbox WHERE user_id = v_user) >= 200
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

-- Never overwrites: replacing a keypair would strand every entry sealed to the old one.
CREATE FUNCTION public.capture_create_keypair(
  p_user_id uuid, p_public_key text, p_wrapped_private_key text, p_vault_check text)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_created integer;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user_id::text, 233));
  IF NOT public.capture_canary_matches(p_user_id, p_vault_check) THEN RETURN 'stale'; END IF;
  INSERT INTO public.expense_capture_keypairs (user_id, public_key, wrapped_private_key)
    VALUES (p_user_id, p_public_key, p_wrapped_private_key)
    ON CONFLICT (user_id) DO NOTHING;
  GET DIAGNOSTICS v_created = ROW_COUNT;
  RETURN CASE WHEN v_created = 1 THEN 'created' ELSE 'exists' END;
END;
$$;

CREATE FUNCTION public.capture_create_key(p_user_id uuid, p_key_hash text, p_vault_check text)
RETURNS TABLE (status text, key_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_id uuid;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user_id::text, 233));
  IF NOT public.capture_canary_matches(p_user_id, p_vault_check) THEN
    RETURN QUERY SELECT 'stale'::text, NULL::uuid;
  ELSIF NOT EXISTS (SELECT 1 FROM public.expense_capture_keypairs WHERE user_id = p_user_id) THEN
    RETURN QUERY SELECT 'no-keypair'::text, NULL::uuid;
  ELSIF (SELECT pg_catalog.count(*) FROM public.expense_capture_keys
    WHERE user_id = p_user_id AND revoked_at IS NULL) >= 2 THEN
    RETURN QUERY SELECT 'limit'::text, NULL::uuid;
  ELSE
    INSERT INTO public.expense_capture_keys (user_id, key_hash)
      VALUES (p_user_id, p_key_hash) RETURNING id INTO v_id;
    RETURN QUERY SELECT 'created'::text, v_id;
  END IF;
END;
$$;

CREATE FUNCTION public.capture_revoke_key(p_user_id uuid, p_key_id uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user_id::text, 233));
  UPDATE public.expense_capture_keys SET revoked_at = pg_catalog.now()
    WHERE id = p_key_id AND user_id = p_user_id AND revoked_at IS NULL;
  RETURN FOUND;
END;
$$;

CREATE FUNCTION public.capture_discard(p_user_id uuid, p_inbox_id uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  DELETE FROM public.expense_capture_inbox WHERE id = p_inbox_id AND user_id = p_user_id;
  RETURN FOUND;
END;
$$;

CREATE FUNCTION public.capture_discard_by_key(p_user_id uuid, p_key_id uuid)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_count integer;
BEGIN
  DELETE FROM public.expense_capture_inbox WHERE key_id = p_key_id AND user_id = p_user_id;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

CREATE FUNCTION public.capture_hold(p_user_id uuid, p_inbox_id uuid, p_reason text)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF p_reason IS NULL THEN RAISE EXCEPTION 'invalid hold reason'; END IF;
  UPDATE public.expense_capture_inbox SET held_reason = p_reason
    WHERE id = p_inbox_id AND user_id = p_user_id;
  RETURN FOUND;
END;
$$;

-- One transaction inserts the expense and removes the inbox row, so a tap is filed at most once
-- and a failure leaves it for the next run. A plain insert: an existing id is never overwritten.
CREATE FUNCTION public.capture_file(
  p_user_id uuid, p_inbox_id uuid, p_allow_held boolean, p_expense_id text,
  p_date timestamptz, p_type text, p_item text, p_info text, p_amount text, p_capture text)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_held text;
  v_inserted integer;
BEGIN
  SELECT held_reason INTO v_held FROM public.expense_capture_inbox
    WHERE id = p_inbox_id AND user_id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RETURN 'gone'; END IF;
  IF v_held IS NOT NULL AND p_allow_held IS NOT TRUE THEN RETURN 'held'; END IF;
  IF coalesce(length(p_expense_id), 0) NOT BETWEEN 1 AND 200
    OR coalesce(length(p_amount), 0) = 0 OR coalesce(length(p_capture), 0) = 0
  THEN RAISE EXCEPTION 'invalid expense' USING ERRCODE = '22023'; END IF;

  INSERT INTO public.expense_records
    (id, user_id, date, type, item, info, amount, split_type, capture)
    VALUES (p_expense_id, p_user_id, p_date, p_type, p_item, p_info, p_amount, 'self', p_capture)
    ON CONFLICT (id) DO NOTHING;
  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  IF v_inserted = 0 THEN
    UPDATE public.expense_capture_inbox SET held_reason = 'possible-duplicate'
      WHERE id = p_inbox_id;
    RETURN 'duplicate';
  END IF;
  DELETE FROM public.expense_capture_inbox WHERE id = p_inbox_id;
  RETURN 'filed';
END;
$$;

-- Only while the stored public key is still the one that failed the check, so a slow caller
-- cannot wipe a replacement keypair.
CREATE FUNCTION public.capture_reset_keypair(p_user_id uuid, p_public_key text)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user_id::text, 233));
  IF NOT EXISTS (SELECT 1 FROM public.expense_capture_keypairs
    WHERE user_id = p_user_id AND public_key = p_public_key)
  THEN RETURN false; END IF;
  UPDATE public.expense_capture_keys SET revoked_at = pg_catalog.now()
    WHERE user_id = p_user_id AND revoked_at IS NULL;
  DELETE FROM public.expense_capture_inbox WHERE user_id = p_user_id;
  DELETE FROM public.expense_capture_keypairs WHERE user_id = p_user_id;
  RETURN true;
END;
$$;

-- A vault reset leaves the wrapped private key unopenable.
CREATE FUNCTION public.capture_purge_on_vault_reset()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  DELETE FROM public.expense_capture_keys WHERE user_id = NEW.id;
  DELETE FROM public.expense_capture_inbox WHERE user_id = NEW.id;
  DELETE FROM public.expense_capture_keypairs WHERE user_id = NEW.id;
  RETURN NULL;
END;
$$;

CREATE TRIGGER trg_capture_purge_on_vault_reset
  AFTER UPDATE OF vault_check_v2 ON public.users_profile
  FOR EACH ROW
  WHEN (OLD.vault_check_v2 IS NOT NULL AND NEW.vault_check_v2 IS NULL)
  EXECUTE FUNCTION public.capture_purge_on_vault_reset();

REVOKE ALL ON FUNCTION public.capture_canary_matches(uuid, text),
  public.capture_purge_on_vault_reset()
  FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.capture_authenticate(text),
  public.capture_ingest(uuid, text, text),
  public.capture_create_keypair(uuid, text, text, text),
  public.capture_create_key(uuid, text, text),
  public.capture_revoke_key(uuid, uuid),
  public.capture_discard(uuid, uuid),
  public.capture_discard_by_key(uuid, uuid),
  public.capture_hold(uuid, uuid, text),
  public.capture_file(uuid, uuid, boolean, text, timestamptz, text, text, text, text, text),
  public.capture_reset_keypair(uuid, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.capture_authenticate(text),
  public.capture_ingest(uuid, text, text),
  public.capture_create_keypair(uuid, text, text, text),
  public.capture_create_key(uuid, text, text),
  public.capture_revoke_key(uuid, uuid),
  public.capture_discard(uuid, uuid),
  public.capture_discard_by_key(uuid, uuid),
  public.capture_hold(uuid, uuid, text),
  public.capture_file(uuid, uuid, boolean, text, timestamptz, text, text, text, text, text),
  public.capture_reset_keypair(uuid, text)
  TO service_role;

COMMIT;

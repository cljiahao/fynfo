-- Encrypted per-user map from Apple Wallet card names to statement card labels, used to match captured payments at import.
BEGIN;

CREATE TABLE public.expense_card_map (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  payload text NOT NULL CHECK (length(payload) BETWEEN 1 AND 32768),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.expense_card_map ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.expense_card_map FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.expense_card_map TO authenticated;
CREATE POLICY "Owner reads expense card map" ON public.expense_card_map
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
CREATE POLICY "Owner inserts expense card map" ON public.expense_card_map
  FOR INSERT TO authenticated WITH CHECK (user_id = (SELECT auth.uid()));
CREATE POLICY "Owner updates expense card map" ON public.expense_card_map
  FOR UPDATE TO authenticated USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));
CREATE POLICY "Owner deletes expense card map" ON public.expense_card_map
  FOR DELETE TO authenticated USING (user_id = (SELECT auth.uid()));

COMMIT;

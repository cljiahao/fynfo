-- Removes the Apple Wallet card map; import now matches payments by amount and date instead. Destructive: owner applies after backup.
BEGIN;

DROP POLICY IF EXISTS "Owner reads expense card map" ON public.expense_card_map;
DROP POLICY IF EXISTS "Owner inserts expense card map" ON public.expense_card_map;
DROP POLICY IF EXISTS "Owner updates expense card map" ON public.expense_card_map;
DROP POLICY IF EXISTS "Owner deletes expense card map" ON public.expense_card_map;
DROP TABLE IF EXISTS public.expense_card_map;

COMMIT;

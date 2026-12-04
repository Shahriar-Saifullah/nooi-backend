-- 20261202_vendor_countries.sql
-- Vendors outside Saudi Arabia (client review, Dec 2026). The vendor's
-- country (vendor_profiles.country) decides the forms they see; see
-- src/services/vendorCountry.ts.
--   1. store profile: Saudi delivery regions, or "ships from" + FOB / EXW
--   2. legal documents: per-document number, expiry and review status live
--      in the existing legal_documents jsonb (no column change)
--   3. payout accounts: international bank transfer details beside the
--      Saudi IBAN. Only Saudi IBANs are paid automatically (Moyasar);
--      international accounts are paid by Nooi's finance team.
--   4. listings: a price history, so admins can see what changed and when
-- Safe to run more than once.

BEGIN;

-- 1. Store profile ------------------------------------------------------------
ALTER TABLE public.vendor_profiles
  ADD COLUMN IF NOT EXISTS delivery_regions text[] NOT NULL DEFAULT '{}',
  -- { "city", "port" }
  ADD COLUMN IF NOT EXISTS ships_from       jsonb  NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS incoterm         text;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'vendor_profiles_incoterm_check') THEN
    ALTER TABLE public.vendor_profiles ADD CONSTRAINT vendor_profiles_incoterm_check CHECK (incoterm IS NULL OR incoterm IN ('FOB', 'EXW'));
  END IF;
END $$;

-- Saudi vendors who never chose: the three regions the old screen showed.
UPDATE public.vendor_profiles
SET delivery_regions = ARRAY['Riyadh', 'Jeddah', 'Eastern Province']
WHERE cardinality(delivery_regions) = 0
  AND (country IS NULL OR country = '' OR country ILIKE 'saudi%' OR upper(country) IN ('SA', 'KSA'));

-- 3. Payout accounts ----------------------------------------------------------
ALTER TABLE public.vendor_payout_accounts
  ADD COLUMN IF NOT EXISTS kind           text NOT NULL DEFAULT 'sa_iban',
  ADD COLUMN IF NOT EXISTS account_number text,
  ADD COLUMN IF NOT EXISTS swift_bic      text,
  ADD COLUMN IF NOT EXISTS bank_address   text,
  ADD COLUMN IF NOT EXISTS bank_country   text;

ALTER TABLE public.vendor_payout_accounts ALTER COLUMN iban DROP NOT NULL;

DO $$
DECLARE c text;
BEGIN
  -- the original CHECK required a Saudi IBAN on every row
  FOR c IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.vendor_payout_accounts'::regclass AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%iban%' AND conname <> 'vendor_payout_accounts_kind_fields'
  LOOP
    EXECUTE format('ALTER TABLE public.vendor_payout_accounts DROP CONSTRAINT %I', c);
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'vendor_payout_accounts_kind_fields') THEN
    ALTER TABLE public.vendor_payout_accounts ADD CONSTRAINT vendor_payout_accounts_kind_fields CHECK (
      (kind = 'sa_iban' AND iban ~ '^SA[0-9]{22}$')
      OR (kind = 'international' AND account_number IS NOT NULL AND swift_bic IS NOT NULL)
    );
  END IF;
END $$;

-- 5. New main categories ------------------------------------------------------
-- Doors, Windows, Ceramics & Tiles, Flooring and Kitchen cabinets — what the
-- factories make. One listing category list (lib/listings/extras.ts
-- LISTING_CATEGORIES) maps onto these types and shop groups.
INSERT INTO public.furniture_types (id, name, category, shop_group, group_sort) VALUES
  ('kitchen-cabinet', 'Kitchen Cabinet', 'kitchen',   'Kitchen',          9),
  ('door',            'Door',            'structure', 'Doors',            11),
  ('window',          'Window',          'structure', 'Windows',          12),
  ('tiles',           'Ceramics & Tiles','structure', 'Ceramics & Tiles', 13),
  ('flooring',        'Flooring',        'structure', 'Flooring',         14)
ON CONFLICT (id) DO UPDATE
  SET name = EXCLUDED.name, category = EXCLUDED.category, shop_group = EXCLUDED.shop_group, group_sort = EXCLUDED.group_sort;

-- 4. Listing price history ----------------------------------------------------
-- [{ "at", "from", "to", "by" }] — newest last. Orders already keep the price
-- they were placed at (order_items.unit_price), so a change only affects new
-- orders; this is the record admins check.
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS price_history jsonb NOT NULL DEFAULT '[]'::jsonb;

COMMIT;

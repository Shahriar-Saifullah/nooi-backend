-- 20261203_factory_batch2.sql
-- Factories, round 2 (client review, Dec 2026).
--   1. listings: priced per piece, per metre of width, per m² or per set;
--      minimum order quantity, packaging and weights, HS code; shoppers enter
--      sizes (width × height, or area) within the vendor's ranges
--   2. currency: a vendor prices in SAR, CNY (RMB) or USD. Shopper prices are
--      always SAR: vendor price × Nooi's rate × (1 + buffer), stored as SAR in
--      the usual columns with the factor used (products.fx_factor), so cart,
--      checkout and payments stay in SAR. Each order line locks the factor,
--      so the factory is owed exactly its own-currency price; Nooi carries
--      the exchange difference (decided Dec 2026).
--   3. factory orders: production stage, ready date, production photos,
--      handover to Nooi (factories outside Saudi Arabia)
-- Safe to run more than once.

BEGIN;

-- 1. Listings -----------------------------------------------------------------
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS min_height_cm int,
  ADD COLUMN IF NOT EXISTS max_height_cm int,
  -- per m²: the shopper gives width × height ('dimensions', e.g. windows) or an area ('area', e.g. tiles)
  ADD COLUMN IF NOT EXISTS sqm_mode      text,
  ADD COLUMN IF NOT EXISTS min_area_m2   numeric(10,2),
  -- per set: what one set contains ("door leaf, frame, 3 hinges, handle")
  ADD COLUMN IF NOT EXISTS set_contents  text,
  ADD COLUMN IF NOT EXISTS min_order_qty int NOT NULL DEFAULT 1,
  -- { "packages", "length_cm", "width_cm", "height_cm", "net_kg", "gross_kg" }
  ADD COLUMN IF NOT EXISTS packaging     jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS hs_code       text,
  ADD COLUMN IF NOT EXISTS currency      text NOT NULL DEFAULT 'SAR',
  -- SAR per one unit of `currency`, buffer included, used for the stored SAR prices
  ADD COLUMN IF NOT EXISTS fx_factor     numeric(12,6) NOT NULL DEFAULT 1;

DO $$
DECLARE c text;
BEGIN
  FOR c IN SELECT conname FROM pg_constraint WHERE conrelid = 'public.products'::regclass AND conname = 'products_price_unit_check' LOOP
    EXECUTE 'ALTER TABLE public.products DROP CONSTRAINT products_price_unit_check';
  END LOOP;
  ALTER TABLE public.products ADD CONSTRAINT products_price_unit_check CHECK (price_unit IN ('unit', 'metre', 'sqm', 'set'));
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'products_sqm_mode_check') THEN
    ALTER TABLE public.products ADD CONSTRAINT products_sqm_mode_check CHECK (sqm_mode IS NULL OR sqm_mode IN ('dimensions', 'area'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'products_moq_check') THEN
    ALTER TABLE public.products ADD CONSTRAINT products_moq_check CHECK (min_order_qty BETWEEN 1 AND 100000);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'products_currency_check') THEN
    ALTER TABLE public.products ADD CONSTRAINT products_currency_check CHECK (currency IN ('SAR', 'CNY', 'USD'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'products_hs_code_check') THEN
    ALTER TABLE public.products ADD CONSTRAINT products_hs_code_check CHECK (hs_code IS NULL OR hs_code ~ '^[0-9]{6,10}$');
  END IF;
END $$;

-- 2. Exchange rates -----------------------------------------------------------
ALTER TABLE public.platform_settings
  -- SAR per 1 unit of each currency, set by Nooi's admins
  ADD COLUMN IF NOT EXISTS fx_rates          jsonb NOT NULL DEFAULT '{"CNY": 0.52, "USD": 3.75}'::jsonb,
  ADD COLUMN IF NOT EXISTS fx_buffer_percent numeric(5,2) NOT NULL DEFAULT 3.00,
  ADD COLUMN IF NOT EXISTS fx_updated_at     timestamptz;

ALTER TABLE public.order_items
  ADD COLUMN IF NOT EXISTS vendor_currency   text,
  ADD COLUMN IF NOT EXISTS fx_factor         numeric(12,6),
  ADD COLUMN IF NOT EXISTS vendor_unit_price numeric(12,2),
  ADD COLUMN IF NOT EXISTS vendor_total      numeric(12,2);

-- Lock the listing's currency and factor on every new order line, so the
-- factory is owed exactly its own-currency price whatever the rate does later.
CREATE OR REPLACE FUNCTION public.order_items_lock_vendor_currency()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE cur text; f numeric;
BEGIN
  IF NEW.vendor_currency IS NULL THEN
    SELECT currency, fx_factor INTO cur, f FROM public.products WHERE id = NEW.product_id;
    NEW.vendor_currency := COALESCE(cur, 'SAR');
    NEW.fx_factor := CASE WHEN COALESCE(f, 0) > 0 THEN f ELSE 1 END;
  END IF;
  NEW.vendor_unit_price := round(NEW.unit_price / NEW.fx_factor, 2);
  NEW.vendor_total := round(NEW.total_price / NEW.fx_factor, 2);
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_order_items_lock_vendor_currency ON public.order_items;
CREATE TRIGGER trg_order_items_lock_vendor_currency
  BEFORE INSERT ON public.order_items
  FOR EACH ROW EXECUTE FUNCTION public.order_items_lock_vendor_currency();

-- 3. Factory orders -----------------------------------------------------------
-- production_stage was written by the vendor portal but never created here.
ALTER TABLE public.order_items
  ADD COLUMN IF NOT EXISTS production_stage text;

ALTER TABLE public.order_shipments
  ADD COLUMN IF NOT EXISTS ready_date        date,
  -- [{ "path", "caption", "uploaded_at", "stage" }] in the private factory-drawings bucket
  ADD COLUMN IF NOT EXISTS production_photos jsonb NOT NULL DEFAULT '[]'::jsonb,
  -- factories outside Saudi Arabia: handed to Nooi's forwarder
  -- { date, place, received_by, reference, packages, note, recorded_at, recorded_by }
  ADD COLUMN IF NOT EXISTS handover          jsonb;

-- 4. Returns ------------------------------------------------------------------
-- The vendor's side of a claim: { note, at, by } — Nooi reads it before deciding.
ALTER TABLE public.order_returns
  ADD COLUMN IF NOT EXISTS vendor_response jsonb;

-- Who pays to send a return back, shown to vendors on their Returns page.
-- Empty means Nooi decides per claim (the page says so).
ALTER TABLE public.platform_settings
  ADD COLUMN IF NOT EXISTS return_shipping_rule text;

-- 5. Language ------------------------------------------------------------------
-- The vendor area's language (en / zh); notifications to this person use it.
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS language text NOT NULL DEFAULT 'en';
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'profiles_language_check') THEN
    ALTER TABLE public.profiles ADD CONSTRAINT profiles_language_check CHECK (language IN ('en', 'ar', 'zh'));
  END IF;
END $$;

COMMIT;

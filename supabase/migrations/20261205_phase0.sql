-- Phase 0 (client brief, 2 Dec 2026) -------------------------------------------
BEGIN;

-- Bug #14: test vendors. Their live listings are taken off sale while set
-- (admin → Vendors → "Test vendor"), and put back when cleared.
ALTER TABLE public.vendor_profiles
  ADD COLUMN IF NOT EXISTS is_test boolean NOT NULL DEFAULT false;

-- Bug #8: vendors are paid only after the return window (the code enforces
-- max(hold, return window); this makes the stored setting say so too).
UPDATE public.platform_settings
   SET payout_hold_days = GREATEST(payout_hold_days, return_window_days)
 WHERE id = 1;

COMMIT;

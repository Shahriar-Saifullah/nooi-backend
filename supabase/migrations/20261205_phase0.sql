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

-- Round 2 (D7): the currency a foreign payout account receives (CNY / USD / SAR).
ALTER TABLE public.vendor_payout_accounts
  ADD COLUMN IF NOT EXISTS receive_currency text;

-- Round 2 (D3): when admins were last told a listing is waiting too long.
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS review_overdue_alerted_at timestamptz;

COMMIT;

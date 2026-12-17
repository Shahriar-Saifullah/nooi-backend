-- Listings imported from Excel (M18) start as drafts: private to the factory
-- until it adds what is missing (photos) and sends them for review.
ALTER TABLE public.products DROP CONSTRAINT IF EXISTS products_listing_status_check;
ALTER TABLE public.products ADD CONSTRAINT products_listing_status_check
  CHECK (listing_status IN ('draft', 'pending', 'approved', 'rejected', 'deactivated'));

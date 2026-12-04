import { pricingOf } from './configure';

/** A product row (+ its variant) as configure.ts's priceLine wants it. */
export function listingForPricing(product: any, variant: any) {
  return {
    ...pricingOf(product),
    options: Array.isArray(product?.options) ? product.options : [],
    width_cm: Number(variant?.width_cm ?? variant?.dimensions_cm?.width) || null,
  };
}

/** The pricing and order columns to select with a product. */
export const PRODUCT_PRICING_COLUMNS =
  'price_unit, min_width_cm, max_width_cm, min_height_cm, max_height_cm, sqm_mode, min_area_m2, set_contents, min_order_qty, currency, fx_factor, options';

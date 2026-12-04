/**
 * Re-pricing foreign-currency listings — services/fxReprice.ts
 * ============================================================================
 * When an admin changes the RMB/USD rates or the buffer, every listing priced
 * in RMB or USD gets new SAR prices (base price, each variant, option
 * surcharges) so the vendor's own amount stays the same. Orders already
 * placed are untouched: their factor is locked on order_items.
 */

import { supabase } from './supabase';
import { fxFactor, mapOptionPrices, reprice, type FxSettings } from './fx';

export interface RepriceResult { listings: number; variants: number; failed: number }

/** The changes for one listing (pure — tested). */
export function repriceListing(
  product: { currency: string; fx_factor: number | string | null; base_price: number | string | null; options?: any },
  variants: { id: string; price: number | string | null }[],
  fx: FxSettings,
) {
  const oldF = Number(product.fx_factor) > 0 ? Number(product.fx_factor) : 1;
  const newF = fxFactor(product.currency, fx);
  const conv = (n: number) => reprice(n, oldF, newF);
  return {
    newFactor: newF,
    unchanged: oldF === newF,
    product: {
      fx_factor: newF,
      base_price: product.base_price == null ? null : conv(Number(product.base_price)),
      options: mapOptionPrices(product.options, conv),
    },
    variants: variants.map(v => ({ id: v.id, price: v.price == null ? null : conv(Number(v.price)) })),
  };
}

export async function repriceForeignListings(fx: FxSettings): Promise<RepriceResult> {
  const out: RepriceResult = { listings: 0, variants: 0, failed: 0 };
  const PAGE = 500;
  for (let from = 0; ; from += PAGE) {
    const { data: products, error } = await supabase.from('products')
      .select('id, currency, fx_factor, base_price, options')
      .neq('currency', 'SAR').order('id').range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    if (!products?.length) break;
    const { data: variants } = await supabase.from('product_variants')
      .select('id, product_id, price').in('product_id', products.map(p => p.id));
    for (const p of products) {
      const plan = repriceListing(p, (variants || []).filter(v => v.product_id === p.id), fx);
      if (plan.unchanged) continue;
      const { error: pe } = await supabase.from('products').update(plan.product).eq('id', p.id);
      if (pe) { out.failed++; console.error('[fx] reprice failed', p.id, pe.message); continue; }
      out.listings++;
      for (const v of plan.variants) {
        if (v.price == null) continue;
        const { error: ve } = await supabase.from('product_variants').update({ price: v.price }).eq('id', v.id);
        if (ve) out.failed++; else out.variants++;
      }
    }
    if (products.length < PAGE) break;
  }
  return out;
}

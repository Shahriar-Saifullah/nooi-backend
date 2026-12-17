/**
 * Vendor returns — controllers/vendorReturns.controller.ts
 *   GET  /vendor/returns                  claims on the vendor's items + the rules
 *   POST /vendor/returns/:id/response     { note }  the vendor's side, before Nooi decides
 */

import { Response } from 'express';
import { supabase } from '../services/supabase';
import { AuthRequest } from '../types';
import { notifyAdmins, links } from '../services/notifications.service';
import { getSettings } from '../services/settings.service';
import { countryCode, isSaudi } from '../services/vendorCountry';
import { CLAIM_STATUS, DEFAULT_RETURN_SHIPPING_RULE, DEFAULT_RETURN_SHIPPING_RULE_ZH, cleanVendorResponse, returnSteps, returnStepsZh } from '../services/vendorReturns';

async function myItemIds(vendorId: string) {
  const { data: stores } = await supabase.from('retailers').select('id').eq('vendor_id', vendorId);
  const ids = (stores || []).map((r: any) => r.id);
  if (!ids.length) return { storeIds: ids, items: [] as any[] };
  const { data: items } = await supabase.from('order_items')
    .select('id, order_id, quantity, unit_price, config_label, vendor_currency, vendor_unit_price, product_variants ( products ( title ) ), orders ( order_number )')
    .in('retailer_id', ids).order('created_at', { ascending: false }).limit(2000);
  return { storeIds: ids, items: items || [] };
}

export async function getVendorReturns(req: AuthRequest, res: Response) {
  try {
    const vendorId = req.user!.id;
    const [{ items }, settings, { data: vp }] = await Promise.all([
      myItemIds(vendorId), getSettings(),
      supabase.from('vendor_profiles').select('country').eq('id', vendorId).maybeSingle(),
    ]);
    const byId = new Map(items.map((i: any) => [i.id, i]));
    const { data: rows, error } = items.length
      ? await supabase.from('order_returns')
        .select('id, order_id, order_item_id, reason, photo_urls, status, refund_amount, decided_at, decision_note, vendor_response, created_at')
        .in('order_item_id', [...byId.keys()]).order('created_at', { ascending: false })
      : { data: [] as any[], error: null };
    if (error) return res.status(400).json({ success: false, error: error.message });
    const claims = (rows || []).map((r: any) => {
      const it: any = byId.get(r.order_item_id) || {};
      const st = CLAIM_STATUS[r.status] ?? { label: r.status, note: '' };
      return {
        id: r.id, order_id: r.order_id, order_number: it.orders?.order_number ?? null,
        item: [it.product_variants?.products?.title ?? 'Item', it.config_label].filter(Boolean).join(' — '),
        quantity: it.quantity ?? 1,
        reason: r.reason, photos: r.photo_urls || [],
        status: r.status, status_label: st.label, status_note: st.note,
        refund_amount: Number(r.refund_amount || 0),
        vendor_currency: it.vendor_currency ?? 'SAR', vendor_unit_price: it.vendor_unit_price ?? null,
        decided_at: r.decided_at, decision_note: r.decision_note,
        vendor_response: r.vendor_response ?? null,
        can_respond: r.status === 'requested' && !r.vendor_response,
        created_at: r.created_at,
      };
    });
    return res.json({
      success: true,
      data: {
        claims,
        rules: {
          window_days: settings.return_window_days,
          steps: returnSteps(settings.return_window_days, isSaudi(countryCode(vp?.country))),
          steps_zh: returnStepsZh(settings.return_window_days, isSaudi(countryCode(vp?.country))),
          return_shipping: settings.return_shipping_rule || DEFAULT_RETURN_SHIPPING_RULE,
          // an admin-written rule is shown as written; the default has a Chinese version
          return_shipping_zh: settings.return_shipping_rule ? null : DEFAULT_RETURN_SHIPPING_RULE_ZH,
          return_shipping_decided: !!settings.return_shipping_rule,
        },
      },
    });
  } catch (e) {
    console.error('getVendorReturns error:', e);
    return res.status(500).json({ success: false, error: 'Internal server error' });
  }
}

export async function respondToReturn(req: AuthRequest, res: Response) {
  const vendorId = req.user!.id;
  const v = cleanVendorResponse(req.body, vendorId);
  if ('error' in v) return res.status(400).json({ success: false, error: v.error });
  const { data: ret } = await supabase.from('order_returns').select('id, order_id, order_item_id, status, vendor_response').eq('id', req.params.id as string).maybeSingle();
  if (!ret) return res.status(404).json({ success: false, error: 'Claim not found' });
  const { data: item } = await supabase.from('order_items').select('retailer_id, retailers ( vendor_id, name ), orders ( order_number )').eq('id', ret.order_item_id).maybeSingle();
  const store: any = Array.isArray((item as any)?.retailers) ? (item as any).retailers[0] : (item as any)?.retailers;
  if (store?.vendor_id !== vendorId) return res.status(404).json({ success: false, error: 'Claim not found' });
  if (ret.status !== 'requested') return res.status(409).json({ success: false, error: 'Nooi has already decided this claim.' });
  if (ret.vendor_response) return res.status(409).json({ success: false, error: 'You have already responded. Contact Nooi support to add more.' });
  const { error } = await supabase.from('order_returns').update({ vendor_response: v }).eq('id', ret.id).is('vendor_response', null);
  if (error) return res.status(400).json({ success: false, error: error.message });
  const order: any = Array.isArray((item as any)?.orders) ? (item as any).orders[0] : (item as any)?.orders;
  await notifyAdmins({
    title: `Vendor responded to a return: ${order?.order_number ?? ''}`,
    message: `${store?.name ?? 'The vendor'}: ${v.note.slice(0, 200)}`,
    type: 'return', link: links.admin('returns', ret.id),
  });
  return res.json({ success: true, data: { vendor_response: v } });
}

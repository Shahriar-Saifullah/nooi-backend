/**
 * Factory order actions — controllers/factoryOrder.controller.ts
 * ============================================================================
 *   GET  /vendor/orders/:shipmentId/factory              ready date, photos, handover
 *   PUT  /vendor/orders/:shipmentId/ready-date           { ready_date: YYYY-MM-DD | null }
 *   POST /vendor/orders/:shipmentId/photos/upload-url    { name, size, type }
 *   POST /vendor/orders/:shipmentId/photos               { path, caption? }
 *   POST /vendor/orders/:shipmentId/handover             { date, place, received_by?, reference?, packages?, note? }
 *
 * Handover replaces "dispatch with a tracking number" for factories outside
 * Saudi Arabia: Nooi collects the goods (FOB / EXW) and ships them on.
 * Photos live in the private factory-drawings bucket under production/.
 */

import { Response } from 'express';
import { supabase } from '../services/supabase';
import { AuthRequest } from '../types';
import { notify, notifyAdmins, links } from '../services/notifications.service';
import { DRAWINGS_BUCKET } from '../services/factory.service';
import { countryCode, isSaudi } from '../services/vendorCountry';
import {
  PRE_DISPATCH, cleanHandover, cleanReadyDate, handoverLine, newPhotoPath, photoPrefix, photoUploadProblem, photosOf,
} from '../services/factoryOrder';

const SIGNED_FOR_SECONDS = 3600;

async function ownShipment(req: AuthRequest) {
  const vendorId = req.user!.id;
  const { data: stores } = await supabase.from('retailers').select('id, name').eq('vendor_id', vendorId);
  const ids = (stores || []).map((r: any) => r.id);
  if (!ids.length) return null;
  const { data } = await supabase.from('order_shipments')
    .select('id, order_id, retailer_id, shipment_status, ready_date, production_photos, handover, orders ( order_number, user_id )')
    .eq('id', req.params.shipmentId as string).in('retailer_id', ids).maybeSingle();
  if (!data) return null;
  const store = (stores || []).find((r: any) => r.id === data.retailer_id);
  return { ...(data as any), store_name: store?.name ?? null, order: Array.isArray((data as any).orders) ? (data as any).orders[0] : (data as any).orders };
}

async function handoverMode(vendorId: string) {
  const { data } = await supabase.from('vendor_profiles').select('country').eq('id', vendorId).maybeSingle();
  return !isSaudi(countryCode(data?.country));
}

/** The factory's own handover terms and port, shown on every order it receives (D5). */
async function shippingTerms(vendorId: string) {
  const { data } = await supabase.from('vendor_profiles').select('country, ships_from, incoterm').eq('id', vendorId).maybeSingle();
  if (!data || isSaudi(countryCode(data.country))) return null;
  return { incoterm: data.incoterm ?? null, city: data.ships_from?.city ?? null, port: data.ships_from?.port ?? null };
}

const notFound = (res: Response) => res.status(404).json({ success: false, error: 'Shipment not found' });

export async function getFactoryOrder(req: AuthRequest, res: Response) {
  const s = await ownShipment(req);
  if (!s) return notFound(res);
  const photos = photosOf(s.production_photos);
  let urls: Record<string, string> = {};
  if (photos.length) {
    const { data } = await supabase.storage.from(DRAWINGS_BUCKET).createSignedUrls(photos.map(p => p.path), SIGNED_FOR_SECONDS);
    urls = Object.fromEntries((data || []).filter(d => d.signedUrl).map(d => [d.path, d.signedUrl]));
  }
  return res.json({
    success: true,
    data: {
      ready_date: s.ready_date ?? null,
      photos: photos.map(p => ({ ...p, url: urls[p.path] ?? null })),
      handover: s.handover ?? null,
      handover_mode: await handoverMode(req.user!.id),
      terms: await shippingTerms(req.user!.id),
      can_hand_over: PRE_DISPATCH.includes(s.shipment_status),
      shipment_status: s.shipment_status,
    },
  });
}

export async function setReadyDate(req: AuthRequest, res: Response) {
  const s = await ownShipment(req);
  if (!s) return notFound(res);
  const v = cleanReadyDate(req.body?.ready_date);
  if ('error' in v) return res.status(400).json({ success: false, error: v.error });
  const { error } = await supabase.from('order_shipments').update({ ready_date: v.ready_date, updated_at: new Date().toISOString() }).eq('id', s.id);
  if (error) return res.status(400).json({ success: false, error: error.message });
  if (v.ready_date && v.ready_date !== s.ready_date && s.order?.user_id) {
    const when = new Date(`${v.ready_date}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
    await notify(s.order.user_id, {
      title: s.ready_date ? 'New ready date for your order' : 'Ready date for your order',
      message: `${s.store_name ?? 'The maker'} expects your piece to be ready on ${when} (order ${s.order.order_number ?? ''}).`,
      type: 'shipment', link: links.order(s.order_id),
    });
  }
  return res.json({ success: true, data: { ready_date: v.ready_date } });
}

export async function productionPhotoUploadUrl(req: AuthRequest, res: Response) {
  const s = await ownShipment(req);
  if (!s) return notFound(res);
  const problem = photoUploadProblem(req.body || {}, photosOf(s.production_photos).length);
  if (problem) return res.status(400).json({ success: false, error: problem });
  const path = newPhotoPath(s.id, req.body?.name);
  const { data, error } = await supabase.storage.from(DRAWINGS_BUCKET).createSignedUploadUrl(path);
  if (error || !data) return res.status(500).json({ success: false, error: error?.message || 'Could not start the upload.' });
  return res.json({ success: true, data: { bucket: DRAWINGS_BUCKET, path, token: data.token, signedUrl: data.signedUrl } });
}

export async function addProductionPhoto(req: AuthRequest, res: Response) {
  const s = await ownShipment(req);
  if (!s) return notFound(res);
  const path = String(req.body?.path || '');
  if (!path.startsWith(photoPrefix(s.id)) || path.includes('..')) return res.status(400).json({ success: false, error: 'Unknown photo.' });
  const photos = photosOf(s.production_photos);
  if (photos.some(p => p.path === path)) return res.json({ success: true, data: { photos } });
  const { data: items } = await supabase.from('order_items').select('production_stage').eq('order_id', s.order_id).eq('retailer_id', s.retailer_id).limit(1);
  const next = [...photos, {
    path, caption: String(req.body?.caption ?? '').trim().slice(0, 200) || null,
    uploaded_at: new Date().toISOString(), stage: items?.[0]?.production_stage ?? null,
  }];
  const { error } = await supabase.from('order_shipments').update({ production_photos: next, updated_at: new Date().toISOString() }).eq('id', s.id);
  if (error) return res.status(400).json({ success: false, error: error.message });
  return res.json({ success: true, data: { photos: next } });
}

export async function recordHandover(req: AuthRequest, res: Response) {
  const s = await ownShipment(req);
  if (!s) return notFound(res);
  if (!(await handoverMode(req.user!.id))) {
    return res.status(400).json({ success: false, error: 'Saudi vendors ship with a carrier and a tracking number.' });
  }
  const h = cleanHandover(req.body, req.user!.id);
  if ('error' in h) return res.status(400).json({ success: false, error: h.error });
  const now = new Date().toISOString();
  const { data: updated, error } = await supabase.from('order_shipments')
    .update({ handover: h, shipment_status: 'in_transit', dispatched_at: now, updated_at: now })
    .eq('id', s.id).in('shipment_status', PRE_DISPATCH)
    .select('id').maybeSingle();
  if (error) return res.status(400).json({ success: false, error: error.message });
  if (!updated) return res.status(409).json({ success: false, error: `This order is already ${String(s.shipment_status).replace(/_/g, ' ')}.` });

  await supabase.from('order_items').update({ item_status: 'shipped' })
    .eq('order_id', s.order_id).eq('retailer_id', s.retailer_id).not('item_status', 'in', '("returned","cancelled")');
  await supabase.from('order_tracking_events').insert({ shipment_id: s.id, status: 'in_transit', location: h.place, description: handoverLine(h), timestamp: now });
  if (s.order?.user_id) {
    await notify(s.order.user_id, {
      title: 'Your piece has left the factory',
      message: `${s.store_name ?? 'The maker'} has handed your order ${s.order.order_number ?? ''} to Nooi, who is shipping it to you. We'll update you as it travels.`,
      type: 'shipment', link: links.order(s.order_id),
    });
  }
  await notifyAdmins({
    title: `Handover to arrange freight: ${s.order?.order_number ?? ''}`,
    message: `${s.store_name ?? 'A factory'}: ${handoverLine(h)}${h.note ? ` — ${h.note}` : ''}`,
    type: 'admin', link: links.admin('orders', s.order_id),
  });
  return res.json({ success: true, data: { handover: h, shipment_status: 'in_transit' } });
}

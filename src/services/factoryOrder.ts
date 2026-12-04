/**
 * Factory orders — services/factoryOrder.ts
 * ============================================================================
 * What a factory records on an order before it leaves (client review, Dec
 * 2026): an editable ready date, production photos, and — for factories
 * outside Saudi Arabia — the handover to Nooi (who ships it on to the
 * customer) instead of a carrier tracking number. Pure checks; the
 * controller is controllers/factoryOrder.controller.ts.
 */

import { randomUUID } from 'crypto';

export const MAX_PRODUCTION_PHOTOS = 20;
export const MAX_PHOTO_BYTES = 15 * 1024 * 1024;
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic'];
export const PRE_DISPATCH = ['label_pending', 'label_created'];

export interface ProductionPhoto { path: string; caption: string | null; uploaded_at: string; stage: string | null }
export interface Handover {
  date: string;
  place: string;
  received_by: string | null;
  reference: string | null;
  packages: number | null;
  note: string | null;
  recorded_at: string;
  recorded_by: string;
}

const day = (v: unknown) => {
  const s = String(v ?? '').trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) ? s : null;
};
const text = (v: unknown, max: number) => {
  const s = String(v ?? '').trim().slice(0, max);
  return s || null;
};

/** A ready date from today to two years out, or null to clear it. */
export function cleanReadyDate(v: unknown, today = new Date()): { ready_date: string | null } | { error: string } {
  if (v === null || v === '') return { ready_date: null };
  const d = day(v);
  if (!d) return { error: 'Ready date: use YYYY-MM-DD.' };
  const t = today.toISOString().slice(0, 10);
  const max = new Date(today); max.setUTCFullYear(max.getUTCFullYear() + 2);
  if (d < t) return { error: 'The ready date is in the past.' };
  if (d > max.toISOString().slice(0, 10)) return { error: 'The ready date is more than two years away.' };
  return { ready_date: d };
}

export function photoUploadProblem(f: { name?: unknown; size?: unknown; type?: unknown }, count: number): string | null {
  if (count >= MAX_PRODUCTION_PHOTOS) return `Up to ${MAX_PRODUCTION_PHOTOS} production photos per order.`;
  if (!PHOTO_TYPES.includes(String(f.type || '').toLowerCase())) return 'Photos: JPG, PNG, WebP or HEIC.';
  const size = Number(f.size);
  if (!(size > 0) || size > MAX_PHOTO_BYTES) return `Each photo up to ${MAX_PHOTO_BYTES / 1024 / 1024} MB.`;
  return null;
}

export const photoPrefix = (shipmentId: string) => `production/${shipmentId}/`;
/** "IMG 2041 (1).HEIC" → "img-2041-1.heic"; only image extensions survive. */
export function photoFileName(name: unknown): string {
  const raw = String(name || '').split(/[\\/]/).pop() || '';
  const m = raw.match(/\.([a-z0-9]{2,5})$/i);
  const ext = m && ['jpg', 'jpeg', 'png', 'webp', 'heic'].includes(m[1].toLowerCase()) ? m[1].toLowerCase() : 'jpg';
  const stem = (m ? raw.slice(0, -m[0].length) : raw).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'photo';
  return `${stem}.${ext}`;
}
export const newPhotoPath = (shipmentId: string, name: unknown) => `${photoPrefix(shipmentId)}${randomUUID()}-${photoFileName(name)}`;

export function photosOf(v: unknown): ProductionPhoto[] {
  return (Array.isArray(v) ? v : []).filter((p: any) => p && typeof p.path === 'string') as ProductionPhoto[];
}

/** The handover to Nooi, from the factory's form. */
export function cleanHandover(body: any, userId: string, now = new Date()): Handover | { error: string } {
  const date = day(body?.date) ?? now.toISOString().slice(0, 10);
  if (date > now.toISOString().slice(0, 10)) return { error: 'The handover date is in the future.' };
  const place = text(body?.place, 200);
  if (!place || place.length < 3) return { error: 'Say where it was handed over (warehouse, port or forwarder).' };
  const pk = Number(body?.packages);
  return {
    date, place,
    received_by: text(body?.received_by, 120),
    reference: text(body?.reference, 120),
    packages: Number.isInteger(pk) && pk > 0 && pk <= 9999 ? pk : null,
    note: text(body?.note, 1000),
    recorded_at: now.toISOString(),
    recorded_by: userId,
  };
}

export function handoverLine(h: Handover): string {
  return [`Handed over to Nooi on ${h.date} at ${h.place}`, h.received_by && `received by ${h.received_by}`, h.packages && `${h.packages} package${h.packages === 1 ? '' : 's'}`, h.reference && `ref. ${h.reference}`]
    .filter(Boolean).join(' · ');
}

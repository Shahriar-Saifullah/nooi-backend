/**
 * Does the 3D model match the listing's size? — services/model3d/sizeCheck.ts
 * ============================================================================
 * Client brief, bug #2: a vendor typed millimetres into centimetre fields and
 * an 18 m "director table" went live. When a model is published we measure
 * its bounding box and compare it with the listing's W × D × H:
 *
 *   admin uploads   real units → each side within ±10%
 *   generated       (Tripo) models have no real scale → the proportions
 *                   (each side ÷ the longest) within ±10 points
 *
 * The planner still draws the model at the listing's size; this only flags
 * listings whose size is probably wrong, for an admin to fix.
 */

export interface Cm { w: number; d: number; h: number }
export interface SizeCheck {
  ok: boolean;
  kind: 'size' | 'proportions';
  listing_cm: Cm;
  model_cm: Cm;
  message: string | null;
  checked_at: string;
}

const TOL = 0.1;
const round1 = (n: number) => Math.round(n * 10) / 10;
const fmt = (c: Cm) => `${round1(c.w)} × ${round1(c.d)} × ${round1(c.h)} cm`;

export function listingCm(variant: any): Cm | null {
  const d = variant?.dimensions_cm ?? {};
  const w = Number(variant?.width_cm ?? d.width), dd = Number(variant?.depth_cm ?? d.depth), h = Number(variant?.height_cm ?? d.height);
  return w > 0 && dd > 0 && h > 0 ? { w, d: dd, h } : null;
}

export function checkModelSize(listing: Cm, modelM: { w: number; d: number; h: number }, source: 'admin_upload' | 'nooi_generated', now = new Date()): SizeCheck {
  const model: Cm = { w: round1(modelM.w * 100), d: round1(modelM.d * 100), h: round1(modelM.h * 100) };
  const base = { listing_cm: listing, model_cm: model, checked_at: now.toISOString() };
  if (source === 'admin_upload') {
    const ratios = [model.w / listing.w, model.d / listing.d, model.h / listing.h];
    const ok = ratios.every(r => Math.abs(r - 1) <= TOL);
    if (ok) return { ok, kind: 'size', ...base, message: null };
    const avg = ratios.reduce((a, b) => a + b, 0) / 3;
    const units = avg > 8 && avg < 12 ? ' The listing looks 10× too small (cm typed as mm?).'
      : avg > 0.08 && avg < 0.12 ? ' The listing looks 10× too big (mm typed as cm?).' : '';
    return { ok, kind: 'size', ...base, message: `The model measures ${fmt(model)} but the listing says ${fmt(listing)}.${units}` };
  }
  const norm = (c: Cm) => { const m = Math.max(c.w, c.d, c.h) || 1; return [c.w / m, c.d / m, c.h / m]; };
  const a = norm(listing), b = norm(model);
  const ok = a.every((v, i) => Math.abs(v - b[i]) <= TOL);
  return {
    ok, kind: 'proportions', ...base,
    message: ok ? null : `The model's shape (${fmt(model)} before scaling) doesn't match the listing's ${fmt(listing)}. Check the size or the photos.`,
  };
}

/** Listing sizes nobody makes as furniture: the mm-in-cm mistake. */
export const MAX_SIDE_CM = 600;
export const MIN_SIDE_CM = 1;
export function implausibleSize(c: Cm | null): boolean {
  return !!c && [c.w, c.d, c.h].some(v => v > MAX_SIDE_CM || v < MIN_SIDE_CM);
}

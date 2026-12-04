/**
 * Vendor settings by country — controllers/vendorSettings.controller.ts
 * ============================================================================
 *   GET  /vendor/settings                 country, store shipping, legal documents (with status)
 *   PUT  /vendor/settings/shipping        delivery regions (SA) or ships-from + FOB/EXW (elsewhere)
 *   POST /vendor/documents/upload-url     sign an upload to the private vendor-documents bucket
 *   POST /vendor/documents                save a document (number, expiry) — goes to Nooi for review
 *   POST /admin/vendors/:id/documents/review   Nooi staff approve or reject one document
 *
 * Rules per country: services/vendorCountry.ts.
 */

import { randomUUID } from 'crypto';
import { Response } from 'express';
import { supabase } from '../services/supabase';
import { AuthRequest } from '../types';
import { getSettings, fxOf } from '../services/settings.service';
import { fxFactor } from '../services/fx';
import { notify, notifyAdmins, links } from '../services/notifications.service';
import {
  SAUDI_REGIONS, INCOTERMS, cleanShipping, cleanUpload, countryCode, daysToExpiry, docStatus, docTypes, isSaudi, remindersDue,
  type StoredDoc,
} from '../services/vendorCountry';

export const DOCUMENT_BUCKET = 'vendor-documents';
const MAX_DOC_BYTES = 10 * 1024 * 1024;

const docsOf = (raw: unknown): StoredDoc[] => (Array.isArray(raw) ? raw.filter((d: any) => d && typeof d.kind === 'string') : []);
/** Some old rows store the bucket name in the path. */
const objectPath = (p: string) => p.replace(new RegExp(`^${DOCUMENT_BUCKET}/`), '');

async function vendorRow(id: string) {
  const { data } = await supabase.from('vendor_profiles')
    .select('id, store_name, business_name, country, city, status, decided_at, fulfillment_type, cr_number, vat_number, legal_documents, delivery_regions, ships_from, incoterm')
    .eq('id', id).maybeSingle();
  return data as any;
}

/** The documents view both the vendor and admins see. */
export function documentsView(v: any, today = new Date()) {
  const code = countryCode(v.country);
  const stored = docsOf(v.legal_documents);
  const types = docTypes(code);
  const known = new Set(types.map(t => t.kind));
  const row = (kind: string, label: string, d: StoredDoc | undefined, extra: object) => ({
    kind, label, ...extra,
    status: docStatus(d, v, today),
    number: d?.number ?? (kind === 'trade_licence' && isSaudi(code) ? v.cr_number : kind === 'vat_certificate' ? v.vat_number : null) ?? null,
    expires_on: d?.expires_on ?? null,
    days_to_expiry: d ? daysToExpiry(d, today) : null,
    name: d?.name ?? null,
    uploaded_at: d?.uploaded_at ?? null,
    reviewed_at: d?.reviewed_at ?? (docStatus(d, v, today) === 'approved' && !d?.status ? v.decided_at ?? null : null),
    reviewed_by_name: d?.reviewed_by_name ?? (docStatus(d, v, today) === 'approved' && !d?.status ? 'Nooi (with your application)' : null),
    review_note: d?.review_note ?? null,
  });
  return [
    ...types.map(t => row(t.kind, t.label, stored.find(d => d.kind === t.kind), {
      zh: t.zh ?? null, number_label: t.numberLabel ?? null, number_hint: t.numberHint ?? null, has_expiry: t.hasExpiry, required: t.required,
    })),
    // documents from before (another country's list): still shown, read-only
    ...stored.filter(d => !known.has(d.kind)).map(d => row(d.kind, d.label || d.kind, d, { zh: null, number_label: null, number_hint: null, has_expiry: !!d.expires_on, required: false, legacy: true })),
  ];
}

/** Send any expiry reminders that are due, and mark them sent. Cheap; run on read. */
export async function remindExpiring(v: any, today = new Date()) {
  const docs = docsOf(v.legal_documents);
  let changed = false;
  const name = v.store_name || v.business_name || 'A vendor';
  for (const d of docs) {
    for (const r of remindersDue(d, today)) {
      const label = d.label || d.kind;
      await notify(v.id, {
        title: r === 'expired' ? `${label} has expired` : `${label} expires soon`,
        message: r === 'expired'
          ? `Upload the renewed document in Settings → Legal documents so your listings stay on sale.`
          : `It expires on ${d.expires_on}. Upload the renewed document in Settings → Legal documents.`,
        type: 'vendor_approval', link: '/sell/settings', essential: true,
        zh: r === 'expired'
          ? { title: `${label} 已过期`, message: '请在“设置 → 法律文件”上传更新后的文件，以免商品下架。' }
          : { title: `${label} 即将过期`, message: `将于 ${d.expires_on} 过期。请在“设置 → 法律文件”上传更新后的文件。` },
      }).catch(() => undefined);
      if (r === 'expired') {
        await notifyAdmins({ title: 'Vendor document expired', message: `${name}: ${label} expired on ${d.expires_on}.`, type: 'admin', link: links.admin('applications', v.id) }).catch(() => undefined);
      }
      d.reminded = { ...(d.reminded ?? {}), [r]: today.toISOString() };
      changed = true;
    }
  }
  if (changed) await supabase.from('vendor_profiles').update({ legal_documents: docs }).eq('id', v.id);
}

/** GET /vendor/settings */
export async function getVendorSettings(req: AuthRequest, res: Response) {
  const v = await vendorRow(req.user!.id);
  if (!v) return res.status(404).json({ success: false, error: 'Vendor profile not found.' });
  await remindExpiring(v).catch(() => undefined);
  const code = countryCode(v.country);
  const [settings, { data: stores }] = await Promise.all([
    getSettings(),
    supabase.from('retailers').select('commission_rate').eq('vendor_id', req.user!.id).limit(1),
  ]);
  const fx = fxOf(settings);
  return res.json({
    success: true,
    data: {
      country: v.country || 'Saudi Arabia', country_code: code, saudi: isSaudi(code),
      fulfillment_type: v.fulfillment_type,
      shipping: {
        delivery_regions: v.delivery_regions ?? [], ships_from: { city: v.ships_from?.city ?? '', port: v.ships_from?.port ?? '' }, incoterm: v.incoterm ?? null,
        region_choices: SAUDI_REGIONS, incoterms: INCOTERMS,
      },
      documents: documentsView(v),
      // who checks documents — shown on the screen, as the client asked
      validation: 'Nooi staff check every document by hand against the official record. There is no automatic check with government registries.',
      // Nooi fixes the rate: what one RMB / USD is worth in SAR on new listings
      fx: {
        rates: fx.rates, buffer_percent: fx.buffer_percent, updated_at: settings.fx_updated_at ?? null,
        factors: { SAR: 1, CNY: fxFactor('CNY', fx), USD: fxFactor('USD', fx) },
        default_currency: code === 'CN' ? 'CNY' : code === 'SA' ? 'SAR' : 'USD',
      },
      commission_rate: Number(stores?.[0]?.commission_rate ?? settings.default_commission_rate),
    },
  });
}

/** PUT /vendor/settings/language  { language: 'en' | 'zh' } — notifications follow it. */
export async function saveVendorLanguage(req: AuthRequest, res: Response) {
  const language = String(req.body?.language || '');
  if (!['en', 'zh'].includes(language)) return res.status(400).json({ success: false, error: 'Language must be en or zh.' });
  const { error } = await supabase.from('profiles').update({ language }).eq('id', req.user!.id);
  if (error) return res.status(400).json({ success: false, error: error.message });
  return res.json({ success: true, data: { language } });
}

/** PUT /vendor/settings/shipping */
export async function saveVendorShipping(req: AuthRequest, res: Response) {
  const v = await vendorRow(req.user!.id);
  if (!v) return res.status(404).json({ success: false, error: 'Vendor profile not found.' });
  const out = cleanShipping(req.body, countryCode(v.country));
  if ('error' in out) return res.status(400).json({ success: false, error: out.error });
  const { error } = await supabase.from('vendor_profiles').update(out).eq('id', v.id);
  if (error) return res.status(500).json({ success: false, error: error.message });
  return res.json({ success: true, data: out });
}

/** POST /vendor/documents/upload-url { kind, name, size } */
export async function documentUploadUrl(req: AuthRequest, res: Response) {
  const v = await vendorRow(req.user!.id);
  if (!v) return res.status(404).json({ success: false, error: 'Vendor profile not found.' });
  const type = docTypes(countryCode(v.country)).find(t => t.kind === req.body?.kind);
  if (!type) return res.status(400).json({ success: false, error: 'Unknown document.' });
  const ext = String(req.body?.name ?? '').toLowerCase().match(/\.(pdf|jpe?g|png)$/)?.[1];
  if (!ext) return res.status(400).json({ success: false, error: 'Use a PDF, JPG or PNG file.' });
  const size = Number(req.body?.size);
  if (!(size > 0) || size > MAX_DOC_BYTES) return res.status(400).json({ success: false, error: 'The file must be under 10 MB.' });
  const path = `${v.id}/${type.kind}-${randomUUID()}.${ext === 'jpeg' ? 'jpg' : ext}`;
  const { data, error } = await supabase.storage.from(DOCUMENT_BUCKET).createSignedUploadUrl(path);
  if (error || !data) return res.status(500).json({ success: false, error: 'Could not start the upload. Please try again.' });
  return res.json({ success: true, data: { bucket: DOCUMENT_BUCKET, path: data.path ?? path, token: data.token } });
}

/** POST /vendor/documents { kind, path, name, size, number?, expires_on? } */
export async function saveVendorDocument(req: AuthRequest, res: Response) {
  const v = await vendorRow(req.user!.id);
  if (!v) return res.status(404).json({ success: false, error: 'Vendor profile not found.' });
  const code = countryCode(v.country);
  const type = docTypes(code).find(t => t.kind === req.body?.kind);
  if (!type) return res.status(400).json({ success: false, error: 'Unknown document.' });
  const { doc, error } = cleanUpload(req.body, type, v.id);
  if (!doc) return res.status(400).json({ success: false, error });
  // the file must really be there
  const dir = doc.path.slice(0, doc.path.lastIndexOf('/'));
  const file = doc.path.slice(doc.path.lastIndexOf('/') + 1);
  const { data: found } = await supabase.storage.from(DOCUMENT_BUCKET).list(dir, { search: file, limit: 5 });
  if (!found?.some(o => o.name === file)) return res.status(400).json({ success: false, error: 'The upload did not finish. Please try again.' });

  const docs = docsOf(v.legal_documents);
  const old = docs.find(d => d.kind === type.kind);
  const next = [...docs.filter(d => d.kind !== type.kind), doc];
  const patch: Record<string, unknown> = { legal_documents: next };
  // keep the columns the rest of the app reads in step
  if (isSaudi(code) && type.kind === 'trade_licence' && doc.number) patch.cr_number = doc.number;
  if (type.kind === 'vat_certificate' && doc.number) patch.vat_number = doc.number;
  if (code === 'CN' && type.kind === 'business_licence' && doc.number) { patch.cr_number = doc.number; patch.vat_number = doc.number; }
  const { error: upErr } = await supabase.from('vendor_profiles').update(patch).eq('id', v.id);
  if (upErr) return res.status(500).json({ success: false, error: upErr.message });
  if (old?.path && old.path !== doc.path) await supabase.storage.from(DOCUMENT_BUCKET).remove([objectPath(old.path)]).catch(() => undefined);

  await notifyAdmins({
    title: 'Vendor document to check',
    message: `${v.store_name || v.business_name || 'A vendor'} uploaded ${type.label}${doc.expires_on ? ` (expires ${doc.expires_on})` : ''}.`,
    type: 'admin', link: links.admin('applications', v.id),
  }).catch(() => undefined);
  return res.json({ success: true, data: { documents: documentsView({ ...v, legal_documents: next }) }, message: 'Uploaded. Nooi will check it, usually within 2 working days.' });
}

/** POST /admin/vendors/:id/documents/review { kind, decision: 'approved' | 'rejected', note? } */
export async function reviewVendorDocument(req: AuthRequest, res: Response) {
  const v = await vendorRow(String(req.params.id));
  if (!v) return res.status(404).json({ success: false, error: 'Vendor not found.' });
  const decision = req.body?.decision;
  if (decision !== 'approved' && decision !== 'rejected') return res.status(400).json({ success: false, error: 'Approve or reject.' });
  const note = String(req.body?.note ?? '').trim().slice(0, 500);
  if (decision === 'rejected' && note.length < 3) return res.status(400).json({ success: false, error: 'Say what is wrong so the vendor can fix it.' });
  const docs = docsOf(v.legal_documents);
  const d = docs.find(x => x.kind === req.body?.kind);
  if (!d) return res.status(404).json({ success: false, error: 'That document has not been uploaded.' });
  const { data: me } = await supabase.from('profiles').select('full_name, email').eq('id', req.user!.id).maybeSingle();
  Object.assign(d, {
    status: decision, reviewed_at: new Date().toISOString(), reviewed_by: req.user!.id,
    reviewed_by_name: (me as any)?.full_name || (me as any)?.email || 'Nooi', review_note: note || null,
  });
  const { error } = await supabase.from('vendor_profiles').update({ legal_documents: docs }).eq('id', v.id);
  if (error) return res.status(500).json({ success: false, error: error.message });
  await supabase.from('admin_audit_log').insert({
    actor_id: req.user?.id, actor_email: req.user?.email || null, action: `vendor.document_${decision}`,
    entity_type: 'vendor', entity_id: v.id, summary: `${decision === 'approved' ? 'Approved' : 'Rejected'} ${d.label || d.kind}${note ? `: ${note}` : ''}`, metadata: { kind: d.kind },
  });
  await notify(v.id, {
    title: decision === 'approved' ? `${d.label || 'Document'} approved` : `${d.label || 'Document'} needs a new upload`,
    message: decision === 'approved' ? 'Nooi has checked your document.' : note,
    type: 'vendor_approval', link: '/sell/settings', essential: true,
    zh: decision === 'approved'
      ? { title: `${d.label || '文件'} 已通过审核`, message: 'Nooi 已核实您的文件。' }
      : { title: `${d.label || '文件'} 需要重新上传`, message: note },
  }).catch(() => undefined);
  return res.json({ success: true, data: { documents: documentsView({ ...v, legal_documents: docs }) } });
}

/** Check every vendor's documents for due expiry reminders (runs twice a day from index.ts). */
export async function sweepDocumentReminders() {
  const { data } = await supabase.from('vendor_profiles')
    .select('id, store_name, business_name, legal_documents')
    .neq('legal_documents', '[]');
  for (const v of data ?? []) await remindExpiring(v).catch(() => undefined);
}

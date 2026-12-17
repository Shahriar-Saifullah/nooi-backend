/**
 * Vendors by country — services/vendorCountry.ts
 * ============================================================================
 * Nooi started with Saudi vendors; factories in China (and elsewhere) now
 * join too. The vendor's country decides which forms they see:
 *
 *   legal documents   SA: commercial registration, VAT certificate,
 *                         authorised signatory ID
 *                     CN: business licence (unified social credit code),
 *                         legal representative ID
 *                     other: business registration, tax certificate,
 *                         authorised signatory ID
 *   store profile     SA: delivery regions (cities)
 *                     elsewhere: ships from (city, port) and handover terms
 *                         (FOB or EXW)
 *   payout account    SA: Saudi IBAN (paid automatically through Moyasar)
 *                     elsewhere: international bank transfer details
 *                         (paid by Nooi's finance team)
 *
 * vendor_profiles.country is free text from sign-up ("Saudi Arabia",
 * "China", "SA" …); countryCode() turns it into an ISO code.
 *
 * Who validates documents: Nooi staff. Each document carries its own review
 * status (pending / approved / rejected) and who reviewed it; expiry dates
 * are tracked and reminded 30 days ahead. SAME FILE as the frontend's
 * lib/vendor/country.ts — change both.
 */

export type DocStatus = 'pending' | 'approved' | 'rejected' | 'expired' | 'missing';

export interface DocType {
  kind: string;
  label: string;
  zh?: string;
  /** what the number on it is called, if it has one */
  numberLabel?: string;
  numberPattern?: RegExp;
  numberHint?: string;
  hasExpiry: boolean;
  required: boolean;
}

const NAMES: Record<string, string> = {
  'saudi arabia': 'SA', 'saudi': 'SA', 'ksa': 'SA', 'kingdom of saudi arabia': 'SA', 'المملكة العربية السعودية': 'SA', 'السعودية': 'SA',
  'china': 'CN', 'prc': 'CN', "people's republic of china": 'CN', '中国': 'CN', 'mainland china': 'CN',
  'united arab emirates': 'AE', 'uae': 'AE', 'kuwait': 'KW', 'qatar': 'QA', 'bahrain': 'BH', 'oman': 'OM',
  'turkey': 'TR', 'türkiye': 'TR', 'italy': 'IT', 'india': 'IN', 'egypt': 'EG', 'germany': 'DE', 'spain': 'ES',
  'vietnam': 'VN', 'viet nam': 'VN', 'malaysia': 'MY', 'indonesia': 'ID', 'bangladesh': 'BD', 'pakistan': 'PK',
  'united kingdom': 'GB', 'uk': 'GB', 'united states': 'US', 'usa': 'US', 'jordan': 'JO', 'lebanon': 'LB',
};

/** ISO 3166 alpha-2 from whatever sign-up stored; empty means Saudi Arabia (the original default). */
export function countryCode(raw: unknown): string {
  const s = String(raw ?? '').trim();
  if (!s) return 'SA';
  if (/^[A-Za-z]{2}$/.test(s)) return s.toUpperCase();
  return NAMES[s.toLowerCase()] ?? 'OTHER';
}

export const isSaudi = (code: string) => code === 'SA';

export function docTypes(code: string): DocType[] {
  if (code === 'SA') return [
    // kinds kept from the original sign-up flow, so existing rows still match
    { kind: 'trade_licence', label: 'Commercial registration (CR)', numberLabel: 'CR number', numberPattern: /^\d{10}$/, numberHint: '10 digits', hasExpiry: true, required: true },
    { kind: 'vat_certificate', label: 'VAT registration certificate', numberLabel: 'VAT number', numberPattern: /^3\d{14}$/, numberHint: '15 digits starting with 3', hasExpiry: false, required: true },
    { kind: 'bank_letter', label: 'Authorised signatory ID or bank letter', hasExpiry: true, required: true },
  ];
  if (code === 'CN') return [
    { kind: 'business_licence', label: 'Business licence', zh: '营业执照', numberLabel: 'Unified social credit code', numberPattern: /^[0-9A-HJ-NPQRTUWXY]{18}$/, numberHint: '18 characters', hasExpiry: true, required: true },
    { kind: 'legal_rep_id', label: 'Legal representative ID', zh: '法定代表人身份证', hasExpiry: true, required: true },
    { kind: 'export_licence', label: 'Export or customs registration (optional)', zh: '海关备案 / 进出口权', hasExpiry: true, required: false },
  ];
  return [
    { kind: 'trade_licence', label: 'Business registration or trade licence', numberLabel: 'Registration number', hasExpiry: true, required: true },
    { kind: 'tax_certificate', label: 'Tax registration certificate', numberLabel: 'Tax number', hasExpiry: false, required: false },
    { kind: 'bank_letter', label: 'Authorised signatory ID', hasExpiry: true, required: true },
  ];
}

export interface StoredDoc {
  kind: string;
  label?: string;
  path: string;
  name?: string;
  size?: number;
  uploaded_at?: string;
  number?: string | null;
  expires_on?: string | null;
  status?: 'pending' | 'approved' | 'rejected';
  reviewed_at?: string | null;
  reviewed_by?: string | null;
  reviewed_by_name?: string | null;
  review_note?: string | null;
  reminded?: Record<string, string>;
}

const day = (d: Date) => d.toISOString().slice(0, 10);

/** The status a vendor and an admin see. Documents from before per-document
 *  review count as approved when the vendor was approved with them. */
export function docStatus(d: StoredDoc | undefined, vendor: { status?: string | null; decided_at?: string | null }, today = new Date()): DocStatus {
  if (!d?.path) return 'missing';
  if (d.expires_on && d.expires_on < day(today)) return 'expired';
  if (d.status) return d.status;
  return vendor.status === 'approved' && (!vendor.decided_at || !d.uploaded_at || d.uploaded_at <= vendor.decided_at) ? 'approved' : 'pending';
}

export function daysToExpiry(d: StoredDoc, today = new Date()): number | null {
  if (!d.expires_on) return null;
  return Math.round((Date.parse(d.expires_on) - Date.parse(day(today))) / 86400000);
}

/** A document the vendor sends, checked against its type. */
export function cleanUpload(raw: any, type: DocType, userId: string, now = new Date()): { doc?: StoredDoc; error?: string } {
  const path = String(raw?.path ?? '');
  if (!path.startsWith(`${userId}/`) || path.includes('..')) return { error: 'That file was not uploaded for your account.' };
  if (!/\.(pdf|jpe?g|png)$/i.test(path)) return { error: 'Use a PDF, JPG or PNG file.' };
  let number: string | null = null;
  if (type.numberLabel) {
    number = String(raw?.number ?? '').replace(/[\s-]/g, '').toUpperCase().slice(0, 40) || null;
    if (type.numberPattern && number && !type.numberPattern.test(number)) return { error: `${type.numberLabel}: ${type.numberHint ?? 'check the number'}.` };
    if (type.required && !number) return { error: `Enter the ${type.numberLabel.toLowerCase()}.` };
  }
  let expires: string | null = null;
  if (type.hasExpiry && raw?.expires_on) {
    const e = String(raw.expires_on).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(e) || Number.isNaN(Date.parse(e))) return { error: 'Enter the expiry date as a date.' };
    if (e < day(now)) return { error: 'That document has already expired.' };
    expires = e;
  }
  return {
    doc: {
      kind: type.kind, label: type.label, path, name: String(raw?.name ?? '').slice(0, 160) || path.split('/').pop(),
      size: Math.max(0, Math.round(Number(raw?.size) || 0)), uploaded_at: now.toISOString(),
      number, expires_on: expires, status: 'pending', reviewed_at: null, reviewed_by: null, review_note: null,
    },
  };
}

/** Which reminders are due for a document: 30 days ahead, and on expiry. */
export function remindersDue(d: StoredDoc, today = new Date()): ('30d' | 'expired')[] {
  const left = daysToExpiry(d, today);
  if (left === null) return [];
  const sent = d.reminded ?? {};
  const out: ('30d' | 'expired')[] = [];
  if (left < 0 && !sent.expired) out.push('expired');
  else if (left >= 0 && left <= 30 && !sent['30d']) out.push('30d');
  return out;
}

// ── store profile ───────────────────────────────────────────────────────────

export const SAUDI_REGIONS = ['Riyadh', 'Jeddah', 'Makkah', 'Madinah', 'Eastern Province', 'Qassim', 'Asir', 'Tabuk', 'Hail', 'Jazan', 'Najran', 'Al Baha', 'Al Jouf', 'Northern Borders'];
export const INCOTERMS = ['FOB', 'EXW'] as const;

export function cleanShipping(raw: any, code: string): { delivery_regions: string[]; ships_from: { city: string; port: string }; incoterm: string | null } | { error: string } {
  if (isSaudi(code)) {
    const regions = Array.isArray(raw?.delivery_regions) ? raw.delivery_regions.filter((r: unknown) => SAUDI_REGIONS.includes(String(r))) : [];
    if (!regions.length) return { error: 'Choose at least one delivery region.' };
    return { delivery_regions: [...new Set<string>(regions)], ships_from: { city: '', port: '' }, incoterm: null };
  }
  const city = String(raw?.ships_from?.city ?? '').trim().slice(0, 80);
  const port = String(raw?.ships_from?.port ?? '').trim().slice(0, 80);
  const incoterm = INCOTERMS.includes(raw?.incoterm) ? raw.incoterm : null;
  if (!city) return { error: 'Enter the city you ship from.' };
  if (!incoterm) return { error: 'Choose the handover terms: FOB or EXW.' };
  if (incoterm === 'FOB' && !port) return { error: 'FOB needs the port where goods are handed over.' };
  return { delivery_regions: [], ships_from: { city, port }, incoterm };
}

/**
 * What a vendor outside Saudi Arabia still has to set before a listing can go
 * live (client round 2, D5): the city it ships from, FOB / EXW, and the port
 * for FOB. Saudi vendors: nothing (their delivery regions are optional here).
 */
export function shippingMissing(vp: { country?: string | null; ships_from?: { city?: string; port?: string } | null; incoterm?: string | null } | null): string | null {
  if (!vp || isSaudi(countryCode(vp.country))) return null;
  const city = String(vp.ships_from?.city ?? '').trim(), port = String(vp.ships_from?.port ?? '').trim();
  if (!city || !vp.incoterm || (vp.incoterm === 'FOB' && !port)) return 'Set "Ships from", the port and the handover terms (FOB or EXW) in Settings → Store profile first.';
  return null;
}

// ── payout accounts ─────────────────────────────────────────────────────────

/** International bank details (non-Saudi vendors): checked loosely, a person verifies them. */
export function cleanInternationalAccount(raw: any): { row?: Record<string, string>; error?: string } {
  const s = (k: string, max: number) => String(raw?.[k] ?? '').trim().slice(0, max);
  const holder = s('account_holder', 140), bank = s('bank_name', 120), address = s('bank_address', 240);
  const account = s('account_number', 40).replace(/\s+/g, '').toUpperCase();
  const swift = s('swift_bic', 11).replace(/\s+/g, '').toUpperCase();
  const phone = s('phone', 24).replace(/[^\d+]/g, '');
  const city = s('city', 80), bankCountry = s('bank_country', 2).toUpperCase();
  // the currency the account receives (client round 2, D7); RMB accounts take CNY
  const cur = s('receive_currency', 3).toUpperCase().replace('RMB', 'CNY');
  const receiveCurrency = ['CNY', 'USD', 'SAR'].includes(cur) ? cur : (bankCountry === 'CN' ? 'CNY' : 'USD');
  if (holder.length < 2) return { error: 'Enter the account holder name exactly as the bank has it.' };
  if (bank.length < 2) return { error: 'Enter the bank name.' };
  if (address.length < 5) return { error: 'Enter the bank address.' };
  if (!/^[A-Z0-9]{5,34}$/.test(account)) return { error: 'Enter the account number (letters and digits only).' };
  if (!/^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(swift)) return { error: 'Enter a valid SWIFT/BIC code (8 or 11 characters).' };
  if (!/^\+\d{7,15}$/.test(phone)) return { error: 'Enter the phone number with the country code, e.g. +86 138 0000 0000.' };
  if (!/^[A-Z]{2}$/.test(bankCountry)) return { error: 'Choose the bank\'s country.' };
  return { row: { account_holder: holder, bank_name: bank, bank_address: address, account_number: account, swift_bic: swift, mobile: phone, city: city || '—', bank_country: bankCountry, receive_currency: receiveCurrency } };
}

export const maskAccount = (a: string) => (a ? `•••• ${a.slice(-4)}` : '');

jest.mock('../services/supabase', () => ({ supabase: { from: jest.fn(), storage: { from: jest.fn() } } }));
import {
  cleanInternationalAccount, cleanShipping, cleanUpload, countryCode, docStatus, docTypes, remindersDue,
} from '../services/vendorCountry';
import { documentsView } from '../controllers/vendorSettings.controller';

describe('vendor country', () => {
  it('reads the free-text country from sign-up', () => {
    expect(countryCode('')).toBe('SA');
    expect(countryCode(null)).toBe('SA');
    expect(countryCode('Saudi Arabia')).toBe('SA');
    expect(countryCode('China')).toBe('CN');
    expect(countryCode('中国')).toBe('CN');
    expect(countryCode('cn')).toBe('CN');
    expect(countryCode('Atlantis')).toBe('OTHER');
  });

  it('asks each country for its own documents', () => {
    expect(docTypes('SA').map(d => d.kind)).toEqual(['trade_licence', 'vat_certificate', 'bank_letter']);
    expect(docTypes('CN').map(d => d.kind)).toEqual(['business_licence', 'legal_rep_id', 'export_licence']);
    expect(docTypes('CN')[0].zh).toBe('营业执照');
  });

  it('checks the document number and expiry', () => {
    const lic = docTypes('CN')[0];
    const now = new Date('2026-12-02T00:00:00Z');
    const ok = cleanUpload({ path: 'u1/business_licence-x.pdf', number: '91510100 MA61OOOO7Q', expires_on: '2030-01-01', size: 10 }, lic, 'u1', now);
    // a USCC is 18 characters from a limited alphabet
    expect(ok.error).toMatch(/18 characters/);
    const good = cleanUpload({ path: 'u1/business_licence-x.pdf', number: '91510100MA61XXXX7Q'.replace(/X/g, '8'), expires_on: '2030-01-01', size: 10 }, lic, 'u1', now);
    expect(good.doc).toMatchObject({ kind: 'business_licence', status: 'pending', expires_on: '2030-01-01' });
    expect(cleanUpload({ path: 'u2/x.pdf', number: '915101008MA6188887Q' }, lic, 'u1').error).toMatch(/not uploaded for your account/);
    expect(cleanUpload({ path: 'u1/x.pdf', number: '91510100MA6188887Q', expires_on: '2020-01-01' }, lic, 'u1', now).error).toMatch(/already expired/);
    const cr = docTypes('SA')[0];
    expect(cleanUpload({ path: 'u1/x.pdf', number: '12345' }, cr, 'u1').error).toMatch(/10 digits/);
  });

  it('shows a real review status instead of a fixed "Valid"', () => {
    const today = new Date('2026-12-02T00:00:00Z');
    const approvedVendor = { status: 'approved', decided_at: '2026-10-01T00:00:00Z' };
    expect(docStatus(undefined, approvedVendor, today)).toBe('missing');
    expect(docStatus({ kind: 'x', path: 'p', uploaded_at: '2026-09-01T00:00:00Z' }, approvedVendor, today)).toBe('approved');   // came with the approved application
    expect(docStatus({ kind: 'x', path: 'p', uploaded_at: '2026-11-01T00:00:00Z' }, approvedVendor, today)).toBe('pending');    // uploaded after approval, not checked
    expect(docStatus({ kind: 'x', path: 'p', status: 'rejected' }, approvedVendor, today)).toBe('rejected');
    expect(docStatus({ kind: 'x', path: 'p', status: 'approved', expires_on: '2026-11-30' }, approvedVendor, today)).toBe('expired');
  });

  it('reminds 30 days before expiry and on expiry, once each', () => {
    const t = new Date('2026-12-02T00:00:00Z');
    expect(remindersDue({ kind: 'x', path: 'p', expires_on: '2026-12-20' }, t)).toEqual(['30d']);
    expect(remindersDue({ kind: 'x', path: 'p', expires_on: '2026-12-20', reminded: { '30d': 'x' } }, t)).toEqual([]);
    expect(remindersDue({ kind: 'x', path: 'p', expires_on: '2026-11-01' }, t)).toEqual(['expired']);
    expect(remindersDue({ kind: 'x', path: 'p', expires_on: '2027-06-01' }, t)).toEqual([]);
    expect(remindersDue({ kind: 'x', path: 'p' }, t)).toEqual([]);
  });

  it('lists the country\'s documents, keeps old ones visible', () => {
    const v = { country: 'China', status: 'approved', decided_at: null, legal_documents: [{ kind: 'trade_licence', label: 'Trade licence', path: 'a.pdf' }] };
    const view = documentsView(v, new Date('2026-12-02T00:00:00Z'));
    expect(view.map(d => d.kind)).toEqual(['business_licence', 'legal_rep_id', 'export_licence', 'trade_licence']);
    expect(view[0].status).toBe('missing');
    expect((view[3] as any).legacy).toBe(true);
  });

  it('store shipping: regions for Saudi vendors, ships-from + FOB/EXW elsewhere', () => {
    expect(cleanShipping({ delivery_regions: ['Riyadh', 'Mars'] }, 'SA')).toEqual({ delivery_regions: ['Riyadh'], ships_from: { city: '', port: '' }, incoterm: null });
    expect(cleanShipping({ delivery_regions: [] }, 'SA')).toEqual({ error: expect.stringMatching(/region/) });
    expect(cleanShipping({ ships_from: { city: 'Foshan', port: 'Nansha' }, incoterm: 'FOB' }, 'CN')).toEqual({ delivery_regions: [], ships_from: { city: 'Foshan', port: 'Nansha' }, incoterm: 'FOB' });
    expect(cleanShipping({ ships_from: { city: 'Foshan' }, incoterm: 'FOB' }, 'CN')).toEqual({ error: expect.stringMatching(/port/) });
    expect(cleanShipping({ ships_from: { city: 'Foshan' }, incoterm: 'EXW' }, 'CN')).toMatchObject({ incoterm: 'EXW' });
  });

  it('international bank accounts need SWIFT, account number and an international phone', () => {
    const base = { account_holder: 'Foshan Example Furniture Co., Ltd.', bank_name: 'Bank of China', bank_address: 'Foshan Branch, Guangdong', account_number: '6217 8500 0000 1234 567', swift_bic: 'bkchcnbj', phone: '+86 138 0000 0000', bank_country: 'cn' };
    expect(cleanInternationalAccount(base).row).toMatchObject({ account_number: '6217850000001234567', swift_bic: 'BKCHCNBJ', mobile: '+8613800000000', bank_country: 'CN' });
    expect(cleanInternationalAccount({ ...base, swift_bic: 'BKC' }).error).toMatch(/SWIFT/);
    expect(cleanInternationalAccount({ ...base, phone: '138 0000 0000' }).error).toMatch(/country code/);
  });
});

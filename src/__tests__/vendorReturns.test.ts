jest.mock('../services/supabase', () => ({ supabase: { from: jest.fn() } }));
import { CLAIM_STATUS, cleanVendorResponse, returnSteps } from '../services/vendorReturns';
import { validateSettingsPatch } from '../services/settings.service';

describe('vendor returns', () => {
  it('steps depend on the vendor country and the window', () => {
    expect(returnSteps(14, true)[0]).toMatch(/14 days/);
    expect(returnSteps(30, true).join(' ')).toMatch(/collection from the shopper/);
    expect(returnSteps(30, false).join(' ')).toMatch(/not usually shipped back abroad/);
  });
  it('every claim status has a label', () => {
    for (const s of ['requested', 'refunding', 'refunded', 'declined']) expect(CLAIM_STATUS[s].label).toBeTruthy();
  });
  it('response needs a sentence', () => {
    expect(cleanVendorResponse({ note: 'ok' }, 'u')).toEqual({ error: expect.any(String) });
    expect(cleanVendorResponse({ note: '  The leg was fine at QC, photo attached.  ' }, 'u')).toMatchObject({ note: 'The leg was fine at QC, photo attached.', by: 'u' });
  });
  it('admin sets the return shipping rule', () => {
    expect(validateSettingsPatch({ return_shipping_rule: '  Factory pays for faults.  ' })).toEqual({ patch: { return_shipping_rule: 'Factory pays for faults.' } });
    expect(validateSettingsPatch({ return_shipping_rule: '' })).toEqual({ patch: { return_shipping_rule: null } });
  });
});

import { shippingMissing, cleanInternationalAccount } from '../services/vendorCountry';
import { returnStepsZh } from '../services/vendorReturns';
describe('round 2: shipping terms, payout currency, Chinese returns', () => {
  it('a China factory needs city, terms and (for FOB) a port before going live', () => {
    expect(shippingMissing({ country: 'China', ships_from: { city: 'Foshan', port: '' }, incoterm: 'FOB' })).toMatch(/Ships from/);
    expect(shippingMissing({ country: 'China', ships_from: { city: 'Foshan', port: '' }, incoterm: 'EXW' })).toBeNull();
    expect(shippingMissing({ country: 'China', ships_from: { city: 'Foshan', port: 'Shenzhen (Yantian)' }, incoterm: 'FOB' })).toBeNull();
    expect(shippingMissing({ country: 'Saudi Arabia', ships_from: null, incoterm: null })).toBeNull();
  });
  it('payout accounts keep the receiving currency', () => {
    const base = { account_holder: 'Foshan Co', bank_name: 'Bank of China', bank_address: 'Foshan branch, 1 Road', account_number: '6222000011112222', swift_bic: 'BKCHCNBJ', phone: '+86 138 0000 0000', bank_country: 'CN' };
    expect(cleanInternationalAccount(base).row?.receive_currency).toBe('CNY');
    expect(cleanInternationalAccount({ ...base, receive_currency: 'usd' }).row?.receive_currency).toBe('USD');
  });
  it('returns steps exist in Chinese', () => {
    expect(returnStepsZh(30, false)[0]).toMatch(/30 天/);
  });
});

import { isOverdue, workingDaysBetween } from '../services/reviewAlerts';
describe('overdue reviews', () => {
  it('counts Saudi working days (Sun–Thu)', () => {
    // Thu 26 Nov → Sun 29 Nov: Fri and Sat are not working days
    expect(workingDaysBetween(new Date('2026-11-26T10:00:00Z'), new Date('2026-11-29T10:00:00Z'))).toBe(1);
  });
  it('alerts once per submission after 2 working days', () => {
    const now = new Date('2026-12-12T10:00:00Z');
    expect(isOverdue('2026-11-30T09:00:00Z', null, now)).toBe(true);
    expect(isOverdue('2026-11-30T09:00:00Z', '2026-12-03T00:00:00Z', now)).toBe(false);
    expect(isOverdue('2026-12-10T09:00:00Z', null, now)).toBe(false);
  });
});

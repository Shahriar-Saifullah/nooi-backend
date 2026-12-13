jest.mock('../services/supabase', () => ({ supabase: { from: jest.fn(), storage: { from: jest.fn() } } }));
import { checkModelSize, implausibleSize, listingCm } from '../services/model3d/sizeCheck';

describe('model size check', () => {
  const now = new Date('2026-12-05T00:00:00Z');
  it('admin uploads: real size within ±10%', () => {
    expect(checkModelSize({ w: 200, d: 90, h: 75 }, { w: 2.05, d: 0.88, h: 0.76 }, 'admin_upload', now).ok).toBe(true);
    const bad = checkModelSize({ w: 1800, d: 1900, h: 750 }, { w: 1.8, d: 1.9, h: 0.75 }, 'admin_upload', now);
    expect(bad.ok).toBe(false);
    expect(bad.message).toMatch(/10× too big/);
  });
  it('generated models: proportions only', () => {
    expect(checkModelSize({ w: 200, d: 90, h: 75 }, { w: 1, d: 0.46, h: 0.37 }, 'nooi_generated', now).ok).toBe(true);
    expect(checkModelSize({ w: 200, d: 90, h: 75 }, { w: 0.5, d: 0.5, h: 1 }, 'nooi_generated', now).ok).toBe(false);
  });
  it('reads variant sizes and spots implausible ones', () => {
    expect(listingCm({ dimensions_cm: { width: 120, depth: 60, height: 75 } })).toEqual({ w: 120, d: 60, h: 75 });
    expect(listingCm({})).toBeNull();
    expect(implausibleSize({ w: 1800, d: 1900, h: 750 })).toBe(true);
    expect(implausibleSize({ w: 220, d: 95, h: 80 })).toBe(false);
  });
});

import { lowCreditMessage } from '../services/model3d';
describe('low 3D credits', () => {
  it('warns under 100 credits with the waiting count', () => {
    expect(lowCreditMessage(20, 42)).toBe('20 credits left — enough for about 0 models. 42 listings are waiting for 3D (about 1260 credits). Top up the provider account.');
    expect(lowCreditMessage(500, 3)).toBeNull();
  });
});

import { effectiveHoldDays } from '../services/payments';
describe('payout hold', () => {
  it('is never shorter than the return window', () => {
    expect(effectiveHoldDays({ payout_hold_days: 0, return_window_days: 30 })).toBe(30);
    expect(effectiveHoldDays({ payout_hold_days: 45, return_window_days: 30 })).toBe(45);
  });
});

import { legalDetailsMissing } from '../services/settings.service';
describe('legal details for receipts', () => {
  it('lists what is missing; checks the VAT number shape', () => {
    expect(legalDetailsMissing({ legal_name: '', cr_number: null, vat_number: '123', legal_address: null })).toHaveLength(4);
    expect(legalDetailsMissing({ legal_name: 'Nooi Co.', cr_number: '1010123456', vat_number: '300123456700003', legal_address: 'Riyadh' })).toEqual([]);
  });
});

jest.mock('../services/supabase', () => ({ supabase: { from: jest.fn(), storage: { from: jest.fn() } } }));
import { cleanHandover, cleanReadyDate, handoverLine, newPhotoPath, photoFileName, photoPrefix, photoUploadProblem, MAX_PRODUCTION_PHOTOS } from '../services/factoryOrder';
import { statementCsv, statementRows, statementTotals, isoDay } from '../services/vendorStatement';

const today = new Date('2026-12-02T10:00:00Z');

describe('factory orders', () => {
  it('ready date', () => {
    expect(cleanReadyDate('2026-12-20', today)).toEqual({ ready_date: '2026-12-20' });
    expect(cleanReadyDate(null, today)).toEqual({ ready_date: null });
    expect(cleanReadyDate('2026-11-30', today)).toEqual({ error: expect.stringMatching(/past/) });
    expect(cleanReadyDate('2030-01-01', today)).toEqual({ error: expect.stringMatching(/two years/) });
    expect(cleanReadyDate('20/12/2026', today)).toEqual({ error: expect.stringMatching(/YYYY/) });
  });
  it('photos', () => {
    expect(photoUploadProblem({ type: 'image/jpeg', size: 1000 }, 0)).toBeNull();
    expect(photoUploadProblem({ type: 'application/pdf', size: 1000 }, 0)).toMatch(/JPG/);
    expect(photoUploadProblem({ type: 'image/png', size: 99e6 }, 0)).toMatch(/MB/);
    expect(photoUploadProblem({ type: 'image/png', size: 10 }, MAX_PRODUCTION_PHOTOS)).toMatch(/Up to/);
    expect(newPhotoPath('s1', '../x y.jpg').startsWith(photoPrefix('s1'))).toBe(true);
    expect(newPhotoPath('s1', '../x y.jpg')).not.toContain('..');
    expect(photoFileName('IMG 2041 (1).HEIC')).toBe('img-2041-1.heic');
    expect(photoFileName('a.exe')).toBe('a.jpg');
  });
  it('handover', () => {
    const h = cleanHandover({ date: '2026-12-01', place: 'Foshan warehouse', packages: '3', reference: 'FW-221' }, 'u1', today);
    expect(h).toMatchObject({ date: '2026-12-01', place: 'Foshan warehouse', packages: 3, reference: 'FW-221', recorded_by: 'u1' });
    expect(handoverLine(h as any)).toBe('Handed over to Nooi on 2026-12-01 at Foshan warehouse · 3 packages · ref. FW-221');
    expect(cleanHandover({ place: 'x' }, 'u1', today)).toEqual({ error: expect.stringMatching(/where/) });
    expect(cleanHandover({ place: 'Port', date: '2027-01-01' }, 'u1', today)).toEqual({ error: expect.stringMatching(/future/) });
  });
});

describe('vendor statement', () => {
  const rows = statementRows([
    { created_at: '2026-11-03T08:00:00Z', kind: 'sale', status: 'paid', gross_minor: 53560, commission_rate: 10, commission_minor: 5356, net_minor: 48204, paid_at: '2026-11-20T00:00:00Z',
      orders: { order_number: 'NOOI-1001' }, order_items: { quantity: 1, config_label: '240 cm wide', vendor_currency: 'CNY', fx_factor: 0.5356, product_variants: { products: { title: 'Sofa, "Hana"' } } } },
    { created_at: '2026-11-04T08:00:00Z', kind: 'sale', status: 'pending', gross_minor: 120000, commission_rate: 12, commission_minor: 14400, net_minor: 105600,
      orders: { order_number: 'NOOI-1002' }, order_items: { quantity: 2, vendor_currency: 'SAR', fx_factor: 1, product_variants: { products: { title: '=cmd' } } } },
  ]);
  it('converts at the locked rate', () => {
    expect(rows[0]).toMatchObject({ currency: 'RMB', gross: 1000, commission: 100, net: 900, net_sar: 482.04, paid_on: '2026-11-20', item: 'Sofa, "Hana" — 240 cm wide' });
    expect(rows[1]).toMatchObject({ currency: 'SAR', net: 1056, quantity: 2, status: 'Pending' });
    expect(statementTotals(rows)).toEqual([{ currency: 'RMB', gross: 1000, commission: 100, net: 900 }, { currency: 'SAR', gross: 1200, commission: 144, net: 1056 }]);
  });
  it('writes safe CSV', () => {
    const csv = statementCsv(rows, { vendor: 'Foshan Co', from: '2026-11-01', to: '2026-11-30' });
    expect(csv.startsWith('﻿')).toBe(true);
    expect(csv).toContain('"Sofa, ""Hana"" — 240 cm wide"');
    expect(csv).toContain("'=cmd");
    expect(csv).toContain('Total,,,,,,,,,,RMB,,1000,100,900,');
    expect(isoDay('nope')).toBeNull();
  });
});

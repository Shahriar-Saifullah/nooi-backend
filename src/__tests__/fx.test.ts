jest.mock('../services/supabase', () => ({ supabase: { from: jest.fn() } }));
import { cleanFx, currencyOf, fxFactor, fxProblem, fromSar, mapOptionPrices, netOfCommission, reprice, toSar, formatVendorMoney } from '../services/fx';
import { repriceListing } from '../services/fxReprice';
import { validateSettingsPatch } from '../services/settings.service';

describe('fx', () => {
  const fx = { rates: { CNY: 0.52, USD: 3.75 }, buffer_percent: 3 };
  it('factors include the buffer; SAR is 1', () => {
    expect(fxFactor('SAR', fx)).toBe(1);
    expect(fxFactor('CNY', fx)).toBe(0.5356);
    expect(fxFactor('RMB', fx)).toBe(0.5356);
    expect(fxFactor('USD', fx)).toBe(3.8625);
    expect(currencyOf('xyz')).toBe('SAR');
  });
  it('converts both ways and re-prices without drift', () => {
    const f = fxFactor('CNY', fx);
    expect(toSar(1000, f)).toBe(535.6);
    expect(fromSar(535.6, f)).toBe(1000);
    let sar = toSar(1234.56, f);
    const f2 = fxFactor('CNY', { ...fx, rates: { ...fx.rates, CNY: 0.55 } });
    for (let i = 0; i < 10; i++) sar = reprice(reprice(sar, f, f2), f2, f);
    expect(fromSar(sar, f)).toBe(1234.56);
  });
  it('options, commission, formatting', () => {
    const g = mapOptionPrices([{ name: 'Legs', choices: [{ name: 'Oak', price_delta: 100 }, { name: 'Pine', price_delta: 0 }] }], n => toSar(n, 0.5));
    expect(g[0].choices!.map(c => c.price_delta)).toEqual([50, 0]);
    expect(netOfCommission(1000, 12)).toBe(880);
    expect(formatVendorMoney(1250, 'CNY')).toBe('RMB 1,250.00');
  });
  it('validates admin edits', () => {
    expect(fxProblem({ rates: { CNY: 0, USD: 3.75 }, buffer_percent: 3 })).toMatch(/RMB/);
    expect(fxProblem({ rates: { CNY: 0.5, USD: 3.75 }, buffer_percent: 50 })).toMatch(/Buffer/);
    expect(cleanFx(null).rates.USD).toBe(3.75);
    expect(validateSettingsPatch({ fx_rates: { CNY: 0.5, USD: 3.75 } })).toEqual({ error: expect.stringMatching(/both/) });
    expect(validateSettingsPatch({ fx_rates: { CNY: '0.51', USD: 3.75 }, fx_buffer_percent: 2 })).toEqual({ patch: { fx_rates: { CNY: 0.51, USD: 3.75 }, fx_buffer_percent: 2 } });
  });
  it('re-prices a listing so the vendor amount stays the same', () => {
    const old = fxFactor('CNY', fx);
    const plan = repriceListing(
      { currency: 'CNY', fx_factor: old, base_price: toSar(2000, old), options: [{ choices: [{ price_delta: toSar(300, old) }] }] },
      [{ id: 'v1', price: toSar(2000, old) }],
      { rates: { CNY: 0.6, USD: 3.75 }, buffer_percent: 0 },
    );
    expect(plan.newFactor).toBe(0.6);
    expect(plan.product.base_price).toBe(1200);
    expect(plan.variants[0].price).toBe(1200);
    expect(plan.product.options[0].choices![0].price_delta).toBe(180);
    expect(repriceListing({ currency: 'CNY', fx_factor: old, base_price: 1 }, [], fx).unchanged).toBe(true);
  });
});

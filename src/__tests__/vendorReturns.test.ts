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

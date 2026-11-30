import assert from 'node:assert/strict';
import test from 'node:test';
import { cstPercent, rateSheet } from './assets/diesel-rate-formula.mjs';

test('the Rate Master follows the rate sheet: CST at 14.9%, Landed Rate, then gross and net landed cost', () => {
  assert.equal(cstPercent, 14.9);
  // The row from the owner's sheet: CST 18.62824224, Landed Rate 143.65000224, Gross 149.55000224.
  const sheet = { basic: '117.22176', excise: '1.8', additionalExcise: '2', specialExcise: '0', aid: '4', freight: '5.90', postSaleDiscount: '0' };
  assert.deepEqual(rateSheet(sheet), { cst: 18.6282, landed: 143.65, gross: 149.55, net: 149.55 });
  // The discount comes off the Landed Rate but not off the value CST is charged on.
  assert.deepEqual(rateSheet({ ...sheet, discount: '1.65' }), { cst: 18.6282, landed: 142, gross: 147.9, net: 147.9 });
  // A Post sale discount lowers only the net landed cost; a Delivered one lowers the Landed Rate and both landed costs.
  assert.deepEqual(rateSheet({ ...sheet, discountType: 'Post sale', postSaleDiscount: '2' }), { cst: 18.6282, landed: 143.65, gross: 149.55, net: 147.55 });
  assert.deepEqual(rateSheet({ ...sheet, discountType: 'Delivered', postSaleDiscount: '2' }), { cst: 18.6282, landed: 141.65, gross: 147.55, net: 147.55 });
  assert.equal(rateSheet({ ...sheet, postSaleDiscount: '2' }), null, 'an amount needs its type');
  assert.deepEqual(rateSheet({ ...sheet, discountType: 'Delivered' }), rateSheet(sheet), 'a type with no amount changes nothing');
  // Empty boxes count as nil.
  assert.deepEqual(rateSheet({ basic: 100, excise: 0 }), { cst: 14.9, landed: 114.9, gross: 114.9, net: 114.9 });
  for (const invalid of [{ ...sheet, basic: '0' }, { ...sheet, basic: '' }, { ...sheet, excise: '' }, { ...sheet, excise: '-1' }, { ...sheet, aid: 'x' },
    { ...sheet, discount: '500' }, { ...sheet, discountType: 'Post sale', postSaleDiscount: '500' }, { ...sheet, freight: '-1' }]) {
    assert.equal(rateSheet(invalid), null);
  }
});

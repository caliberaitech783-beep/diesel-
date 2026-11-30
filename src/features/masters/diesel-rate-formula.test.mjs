import assert from 'node:assert/strict';
import test from 'node:test';
import { cstPercent, rateSheet } from './assets/diesel-rate-formula.mjs';

test('the Rate Master follows the rate sheet: typed CST, Landed Rate, then gross and net landed cost', () => {
  assert.equal(cstPercent, 14.9);
  // The row from the owner's sheet, with its CST typed in: Landed Rate 143.65. Gross is the Landed Rate less the
  // discount amount; Net adds the freight rate.
  const sheet = { basic: '117.22176', excise: '1.8', additionalExcise: '2', specialExcise: '0', aid: '4', cst: '18.62824', freight: '5.90', postSaleDiscount: '0' };
  assert.deepEqual(rateSheet(sheet), { landed: 143.65, gross: 143.65, net: 149.55 });
  // CST is whatever was typed; nothing is worked out for it, and an empty box counts as nil.
  assert.deepEqual(rateSheet({ ...sheet, cst: '1.1622' }), { landed: 126.184, gross: 126.184, net: 132.084 });
  assert.deepEqual(rateSheet({ ...sheet, cst: '' }), { landed: 125.0218, gross: 125.0218, net: 130.9218 });
  // The discount on basic price comes off the Landed Rate.
  assert.deepEqual(rateSheet({ ...sheet, discount: '1.65' }), { landed: 142, gross: 142, net: 147.9 });
  // The discount amount comes off the gross landed cost whichever type it is; the type is only recorded.
  for (const discountType of ['Post sale', 'Delivered']) {
    assert.deepEqual(rateSheet({ ...sheet, discountType, postSaleDiscount: '2' }), { landed: 143.65, gross: 141.65, net: 147.55 });
  }
  assert.equal(rateSheet({ ...sheet, postSaleDiscount: '2' }), null, 'an amount needs its type');
  assert.deepEqual(rateSheet({ ...sheet, discountType: 'Delivered' }), rateSheet(sheet), 'a type with no amount changes nothing');
  assert.deepEqual(rateSheet({ basic: 100, excise: 0 }), { landed: 100, gross: 100, net: 100 });
  assert.deepEqual(rateSheet({ basic: 100 }), { landed: 100, gross: 100, net: 100 }, 'every box but the basic rate may be left blank');
  assert.deepEqual(rateSheet({ ...sheet, excise: '' }), { landed: 141.85, gross: 141.85, net: 147.75 });
  for (const invalid of [{ ...sheet, basic: '0' }, { ...sheet, basic: '' }, { ...sheet, excise: '-1' }, { ...sheet, aid: 'x' }, { ...sheet, cst: '-1' }, { ...sheet, cst: 'x' },
    { ...sheet, discount: '500' }, { ...sheet, discountType: 'Post sale', postSaleDiscount: '500' }, { ...sheet, freight: '-1' }]) {
    assert.equal(rateSheet(invalid), null);
  }
});

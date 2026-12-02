import assert from 'node:assert/strict';
import test from 'node:test';
import { cstPercent, rateSheet } from './assets/diesel-rate-formula.mjs';

test('the Rate Master follows the rate sheet: worked-out CST, Landed Rate, then gross and net landed cost', () => {
  assert.equal(cstPercent, 14.9);
  // The row from the owner's sheet. CST is 14.9% of the basic rate and the duties together: 18.62824, as the sheet has it.
  // Landed Rate 143.65; Gross is the Landed Rate less the discount amount; Net adds the freight rate.
  const sheet = { basic: '117.22176', excise: '1.8', additionalExcise: '2', specialExcise: '0', aid: '4', freight: '5.90', postSaleDiscount: '0' };
  assert.deepEqual(rateSheet(sheet), { cst: 18.62824, landed: 143.65, gross: 143.65, net: 149.55 });
  // The supplier's invoice: (112.92775 + 1.8 + 2 + 0 + 4) x 14.9% = 17.98843.
  assert.equal(rateSheet({ basic: '112.92775', excise: '1.8', additionalExcise: '2', specialExcise: '0', aid: '4' }).cst, 17.98843);
  // A typed CST is ignored, whatever it holds: the figure is always worked out.
  for (const cst of ['1.1622', '', '-1', 'x']) assert.deepEqual(rateSheet({ ...sheet, cst }), rateSheet(sheet));
  // The discount on basic price comes off the Landed Rate, not off the amount CST is worked on.
  assert.deepEqual(rateSheet({ ...sheet, discount: '1.65' }), { cst: 18.62824, landed: 142, gross: 142, net: 147.9 });
  // The discount amount comes off the gross landed cost whichever type it is; the type is only recorded.
  for (const discountType of ['Post sale', 'Delivered']) {
    assert.deepEqual(rateSheet({ ...sheet, discountType, postSaleDiscount: '2' }), { cst: 18.62824, landed: 143.65, gross: 141.65, net: 147.55 });
  }
  assert.equal(rateSheet({ ...sheet, postSaleDiscount: '2' }), null, 'an amount needs its type');
  assert.deepEqual(rateSheet({ ...sheet, discountType: 'Delivered' }), rateSheet(sheet), 'a type with no amount changes nothing');
  assert.deepEqual(rateSheet({ basic: 100, excise: 0 }), { cst: 14.9, landed: 114.9, gross: 114.9, net: 114.9 });
  assert.deepEqual(rateSheet({ basic: 100 }), { cst: 14.9, landed: 114.9, gross: 114.9, net: 114.9 }, 'every box but the basic rate may be left blank');
  assert.deepEqual(rateSheet({ ...sheet, excise: '' }), { cst: 18.36004, landed: 141.5818, gross: 141.5818, net: 147.4818 });
  for (const invalid of [{ ...sheet, basic: '0' }, { ...sheet, basic: '' }, { ...sheet, excise: '-1' }, { ...sheet, aid: 'x' },
    { ...sheet, discount: '500' }, { ...sheet, discountType: 'Post sale', postSaleDiscount: '500' }, { ...sheet, freight: '-1' }]) {
    assert.equal(rateSheet(invalid), null);
  }
});

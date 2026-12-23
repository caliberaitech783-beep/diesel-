import assert from 'node:assert/strict';
import test from 'node:test';
import { cstPercent, rateSheet, rateProblem } from './assets/diesel-rate-formula.mjs';
import { ratePeriods } from './rate-periods.mjs';

test('the Rate Master follows the template: typed CST %, VAT not rounded before the Landed Rate, then gross and net landed cost', () => {
  assert.equal(cstPercent, 14.9, 'a rate saved before CST (%) had a box was worked at 14.9%');
  // CST = 14.9% of (117.22176 + 1.8 + 2 + 0 + 4) = 18.62824224.
  const sheet = { basic: '117.22176', excise: '1.8', additionalExcise: '2', specialExcise: '0', aid: '4', cstRate: '14.9', freight: '5.90', postSaleDiscount: '0', basis: 'EXMI' };
  // Gross and net landed cost take VAT at its VAT %, with every other term.
  assert.deepEqual(rateSheet(sheet), { cst: 18.6282422, landed: 143.6500022, gross: 143.6500022, net: 149.5500022 });
  assert.equal(rateSheet({ ...sheet, cstRate: '5' }).cst, 6.251088, 'the CST percent is the one typed');
  assert.equal(rateSheet({ ...sheet, cstRate: '' }).cst, 0, 'a blank CST percent means no CST');
  // The discount on basic price comes off the Landed Rate, not off the amount CST is worked on.
  assert.deepEqual(rateSheet({ ...sheet, discount: '1.65' }), { cst: 18.6282422, landed: 142.0000022, gross: 142.0000022, net: 147.9000022 });
  for (const discountType of ['Post sale', 'Delivered']) {
    assert.deepEqual(rateSheet({ ...sheet, discountType, postSaleDiscount: '2' }), { cst: 18.6282422, landed: 143.6500022, gross: 141.6500022, net: 147.5500022 });
  }
  assert.equal(rateSheet({ ...sheet, postSaleDiscount: '2' }), null, 'an amount needs its type');
  assert.deepEqual(rateSheet({ ...sheet, basis: 'Delivered' }), { cst: 18.6282422, landed: 143.6500022, gross: 143.6500022, net: 143.6500022 }, 'a Delivered price has no freight');
  assert.deepEqual(rateSheet({ basic: 100 }), { cst: 0, landed: 100, gross: 100, net: 100 }, 'every box but the basic rate may be left blank');
  for (const invalid of [{ ...sheet, basic: '0' }, { ...sheet, basic: '' }, { ...sheet, excise: '-1' }, { ...sheet, aid: 'x' }, { ...sheet, cstRate: '101' },
    { ...sheet, discount: '500' }, { ...sheet, discountType: 'Post sale', postSaleDiscount: '500' }, { ...sheet, freight: '-1' }]) {
    assert.equal(rateSheet(invalid), null);
  }
  assert.equal(rateProblem({ ...sheet, basic: '0' }), 'Basic rate must be greater than 0.');
  assert.equal(rateProblem({ ...sheet, discount: '500' }), 'The discount on basic price cannot be more than the basic rate.');
  assert.equal(rateProblem({ ...sheet, postSaleDiscount: '2' }), 'Choose the discount type for the discount amount.');
  assert.equal(rateProblem(sheet), '');
});

test('the owner’s sheet of 23-12-2026: 35,000 L at the Landed Rate comes to the sheet’s total', () => {
  const sheet = rateSheet({ basic: '91.02726', discount: '0', excise: '1.8', additionalExcise: '2', specialExcise: '0', aid: '4', cstRate: '14.9', discountType: 'Post sale', postSaleDiscount: '11', freight: '4.25', basis: 'EXMI' });
  assert.deepEqual([sheet.landed, sheet.gross, sheet.net], [113.5525217, 102.5525217, 106.8025217]);
  assert.equal(Math.round(sheet.landed * 35000 * 100) / 100, 3974338.26);
});

test('a new rate closes the earlier open rate the day before it starts, and a real overlap is refused', () => {
  const rate = (id, from, to, extra = {}) => ({ id, code: id, status: 'pending', values: { Supplier: 'IOCL', Depot: 'Nagpur', Location: 'Majri OC', 'Price basis (EXMI / Delivered)': 'EXMI', 'Effective from': from, ...(to ? { 'Effective to': to } : {}), ...extra } });
  const open = rate('RM1', '2026-11-01'), fresh = rate('NEW', '2026-12-05').values;
  assert.deepEqual(ratePeriods(fresh, [open]), { close: [open], closeOn: '2026-12-04' });
  assert.deepEqual(ratePeriods(fresh, [rate('RM2', '2026-11-01', '2026-11-30')]).close, [], 'an ended rate is left alone');
  assert.deepEqual(ratePeriods(fresh, [rate('RM3', '2026-11-01', '', { Depot: 'Chandrapur' })]).close, [], 'another depot is another rate');
  assert.match(ratePeriods(fresh, [rate('RM4', '2026-12-01', '2026-12-10')]).error, /dates overlap rate RM4 \(01-12-2026 to 10-12-2026\)/);
  assert.match(ratePeriods(rate('NEW', '2026-10-01', '2026-11-15').values, [open]).error, /overlap rate RM1 \(01-11-2026 to open\)/, 'a rate starting before the open one cannot close it');
  assert.deepEqual(ratePeriods(open.values, [open], 'RM1').close, [], 'a rate does not clash with itself when edited');
});

test('Rate IDs number rates in the order they were first saved, by financial year', async () => {
  const { rateIds } = await import('./rate-periods.mjs');
  const ids = rateIds([{ id: 'b', changes: [{ at: '2026-12-02T10:00:00Z' }] }, { id: 'a', changes: [{ at: '2026-11-01T10:00:00Z' }] }, { id: 'c', status: 'deleted', changes: [{ at: '2026-12-03T10:00:00Z' }] }, { id: 'd', changes: [{ at: '2027-04-02T10:00:00Z' }] }]);
  assert.deepEqual(Object.fromEntries(ids), { a: 'RM/26-27/00001', b: 'RM/26-27/00002', c: 'RM/26-27/00003', d: 'RM/27-28/00001' });
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { purchaseOrderSheet, purchaseOrderPdf } from './purchase-order-pdf.mjs';
import { purchaseOrderView } from './purchase-order-view.mjs';
import { purchaseOrderExportRows } from './entry-register.mjs';

const order = { id: 'p1', type: 'E2', site: 'Jayant', day: '2026-12-18', status: 'Posted', number: 'CMLL/POD/JOC/26-27/00009', rev: 1, created: '2026-12-18T07:00:00Z',
  data: { supplier: 'X', litres: 10000, rateAfter: 90, basis: 'Ex-depot', freightBy: 'Outsourced', transporter: 'ASHOK ROADWAYS', vehicleNo: 'GJ39T6878', freightRate: 4.25 }, result: {} };

test('the PO transporter and vehicle show on the saved order, its PDF and the PO download', async () => {
  const freight = purchaseOrderSheet(order, [order]).closing.find(([title]) => title === 'Freight & Logistics')[1];
  assert.deepEqual(freight.filter(([label]) => ['Freight Type', 'Transporter Name', 'Vehicle No.'].includes(label)), [['Freight Type', 'To Pay (Outsourced)'], ['Transporter Name', 'ASHOK ROADWAYS'], ['Vehicle No.', 'GJ39T6878']]);
  const view = purchaseOrderView(order, [order]);
  for (const part of ['Transporter Name', 'ASHOK ROADWAYS', 'Vehicle No.', 'GJ39T6878']) assert.ok(view.includes(part), part);
  const [head, row] = purchaseOrderExportRows([order]);
  assert.deepEqual([row[head.indexOf('Transporter Name')], row[head.indexOf('Vehicle No.')]], ['ASHOK ROADWAYS', 'GJ39T6878']);
  const pdf = Buffer.from(await purchaseOrderPdf(order, [order]));
  assert.equal(pdf.subarray(0, 4).toString(), '%PDF');
  const inHouse = purchaseOrderSheet({ ...order, data: { ...order.data, freightBy: 'In House', transporter: 'CMLL' } }, [order]).closing[0][1];
  assert.ok(inHouse.some(([label, value]) => label === 'Transporter Name' && value === 'CALIBER MINING AND LOGISTICS LIMITED'));
});

test('a transporter can be typed on the purchase order, and its schedule and GRN take the same name', async () => {
  const { validateFields } = await import('./entry-rules.mjs'), { byId } = await import('./catalog.mjs'), { withTypedCarriers } = await import('./freight-modes.mjs');
  const only = type => ({ fields: byId[type].fields.filter(field => field.key === 'transporter') });
  const take = (type, name) => validateFields(only(type), { transporter: name }).transporter;
  const listed = byId.E4.fields.find(field => field.key === 'transporter').options[0];
  for (const type of ['E2', 'E4', 'E7']) {
    assert.equal(take(type, '  New  Shree   Roadlines '), 'NEW SHREE ROADLINES', type);
    assert.equal(take(type, listed.toLowerCase()), listed, type + ': a listed name stays the listed one');
    for (const wrong of ['ab', '12345', 'x'.repeat(121)]) assert.throws(() => take(type, wrong), /Type the full name/, type);
  }
  assert.throws(() => validateFields({ fields: byId.E2.fields.filter(field => field.key === 'supplier') }, { supplier: 'NOBODY LTD' }), /Choose a listed/, 'the vendor still comes from the Account Master');
  const rows = [{ type: 'E2', data: { transporter: 'NEW SHREE ROADLINES' } }, { type: 'E2', data: { transporter: 'CMLL' } }, { type: 'E2', data: {} }];
  assert.deepEqual(withTypedCarriers([['A', 'A']], rows, 'A').map(([name]) => name), ['A', 'NEW SHREE ROADLINES']);
});

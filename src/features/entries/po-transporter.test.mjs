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

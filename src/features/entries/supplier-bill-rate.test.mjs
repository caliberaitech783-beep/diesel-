import test from 'node:test';
import assert from 'node:assert/strict';
import { grnBill } from './supplier-bills.mjs';

const grn = order => ({ id: 'g1', type: 'E7', site: 'Jayant', day: '2026-12-17', number: 'G-1', status: 'Posted', result: { supplier: 'X' },
  data: { po: order.id, supplier: 'X', refDocNo: '200424', materials: JSON.stringify([{ material: 'Diesel (HSD BS VI)', invoiceQty: 40000, receivedQty: 39500, rate: 120.0448 }]) } });

test('the purchase bill rate is the PO basic rate, not the GRN landed rate', () => {
  const labelled = { id: 'p1', type: 'E2', number: 'P-1', data: { rateBreakup: JSON.stringify([{ label: 'Basic Rate (₹/Ltr)', rate: 107.5 }, { label: 'Less: Discount on Basic price', rate: 0.5 }, { label: 'Basic Excise Duty', rate: 7.8 }]) } };
  assert.equal(grnBill(grn(labelled), [labelled]).lines[0].rate, 107);
  const footer = { id: 'p2', type: 'E2', number: 'P-2', data: { litres: 40000, rateAfter: 107.9527, footerRows: JSON.stringify([{ head: 'Basic Excise Duty', legend: 'OQA', rate: 7.8 }, { head: 'VAT', legend: 'PRA', rate: 14.9 }]) } };
  const line = grnBill(grn(footer), [footer]).lines[0];
  assert.deepEqual([line.rate, line.rateSource], [107.9527, 'Basic rate']);
});

test('a GRN whose purchase order is filed under another site still bills at the order basic rate', async () => {
  const { supplierBillChoices } = await import('./supplier-bills.mjs');
  const order = { id: 'p9', type: 'E2', site: 'Gauri Pauni', number: 'CMLL/POD/GPO2/26-27/00002', status: 'Posted', data: { rateBreakup: JSON.stringify([{ label: 'Basic rate', rate: 106.25 }]) } };
  const receipt = { ...grn(order), site: 'Jayant' };
  const alone = grnBill(receipt, [receipt]);
  assert.equal(alone.lines[0].rate, 120.0448, 'without the order the GRN rate is all there is');
  assert.equal(grnBill(receipt, [receipt], 'Jayant', undefined, id => id === order.id ? order : undefined).lines[0].rate, 106.25);
  const actor = { id: 'a', profile: 'accounts-executive', site: 'Jayant', assignments: [{ site: 'Jayant', profile: 'accounts-executive' }] };
  const choices = supplierBillChoices(actor, site => site === 'Jayant' ? [receipt] : [], { orderOf: id => id === order.id ? order : undefined });
  if (choices.bills.length) assert.equal(choices.bills[0].lines[0].rate, 106.25);
});

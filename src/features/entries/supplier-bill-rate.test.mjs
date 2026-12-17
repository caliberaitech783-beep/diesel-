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

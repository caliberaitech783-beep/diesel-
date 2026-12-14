import assert from 'node:assert/strict';
import test from 'node:test';
import { quickView } from './quick-view.mjs';

const po = { id: 'p1', type: 'E2', site: 'Jayant', status: 'Posted', day: '2026-12-02', number: 'CMLL/POD/JOC/26-27/00005', data: {}, result: {} };
const grn = { id: 'g1', type: 'E7', site: 'Jayant', status: 'Posted', day: '2026-12-04', number: 'CMLL/GRN/JOC/26-27/00004', createdBy: 'Suyog Patil', createdByRole: 'Site Store',
  data: { po: 'p1', materialIn: 'CMLL/MTI/JOC/26-27/00004', refDocNo: '2410016406', freightType: 'To Pay' },
  result: { supplier: 'RELIANCE INDUSTRIES LTD', vehicle: 'MH34BZ3283', received: 20000, accepted: 19980, shortage: 20, value: 1932800, freightCost: 124000, voucher: { number: 'CMLL/VCH/JOC/26-27/00009' } } };

test('a GRN clicked on a Purchase Bill opens its main facts in the quick view, with a link to the full record', () => {
  const view = quickView(grn, [po, grn]);
  assert.deepEqual([view.href, view.name, view.number, view.status, view.tone, view.day, view.createdBy],
    ['/entries/record/g1', 'GRN & Department Inspection', 'CMLL/GRN/JOC/26-27/00004', 'Posted', 'posted', '04-12-2026', 'Suyog Patil · Site Store']);
  const facts = Object.fromEntries(view.facts);
  assert.deepEqual([facts.Supplier, facts['Purchase order'], facts['Invoice No.'], facts.Received, facts.Accepted, facts.Shortage, facts.Rate, facts['Diesel value'], facts.Freight, facts['GRN voucher']],
    ['RELIANCE INDUSTRIES LTD', 'CMLL/POD/JOC/26-27/00005', '2410016406', '20,000 L', '19,980 L', '20 L', '₹ 96.64 / L', '₹ 19,32,800.00', 'To Pay · ₹ 1,24,000.00', 'CMLL/VCH/JOC/26-27/00009']);
  assert.ok(view.facts.every(([, value]) => value), 'empty facts are left out');
});

test('a voucher in the quick view lists its Dr and Cr lines', () => {
  const voucher = { id: 'v1', type: 'E21', site: 'Jayant', status: 'Posted', day: '2026-12-09', number: 'CMLL/VCH/JOC/26-27/00010',
    data: { voucherType: 'Journal', autoRef: 'CMLL/SBM/JOC/26-27/00003', lines: [{ side: 'Dr', account: 'RELIANCE INDUSTRIES LTD', amount: 1789 }, { side: 'Cr', account: 'TDS 194Q PURCHASE OF GOODS PAYABLE', amount: 1789 }] },
    result: { total: 1789 } };
  const facts = quickView(voucher).facts;
  assert.deepEqual(facts.slice(0, 5), [['Voucher type', 'Journal'], ['Auto Ref', 'CMLL/SBM/JOC/26-27/00003'], ['Total', '₹ 1,789.00'],
    ['Dr · RELIANCE INDUSTRIES LTD', '₹ 1,789.00'], ['Cr · TDS 194Q PURCHASE OF GOODS PAYABLE', '₹ 1,789.00']]);
});

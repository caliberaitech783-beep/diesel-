import assert from 'node:assert/strict';
import test from 'node:test';
import { dumpRows, dumpFilter } from './stock-movement-dump.mjs';

const storages = [{ code: 'MCS', name: 'MAJRI CAMP STORAGE', loc: 'CMPL Nagpur', site: 'majri oc' }, { code: 'B6', name: 'MH34BG9504', loc: 'CMPL Nagpur', site: 'majri oc' }];

test('the stock movement dump lists each movement with its doctype, module, voucher, signed quantity and amount, and the rate', () => {
  const movements = [
    { site: 'majri oc', storage: 'MCS', qty: 25000, value: 2281500, date: '2026-04-01', type: 'GRN', doc: 'CMLL/GRN/SCO/26-27/00321' },
    { site: 'majri oc', storage: 'B6', qty: 1628, value: 147887.52, date: '2026-04-02', type: 'Diesel Issue', doc: 'CMLL/VFI/SCO/26-27/00332' },
  ];
  const docs = [{ type: 'E21', status: 'Posted', number: 'CMLL/JRN/SCO/26-27/00031', data: { autoRef: 'CMLL/GRN/SCO/26-27/00321' } }];
  const rows = dumpRows(movements, docs, storages);
  assert.deepEqual(rows[0], { date: '2026-04-01', document: 'CMLL/GRN/SCO/26-27/00321', doctype: 'Receipt', voucher: 'CMLL/JRN/SCO/26-27/00031', module: 'GRN', movement: 'GRN',
    location: 'CMPL Nagpur', storage: 'MCS - MAJRI CAMP STORAGE', item: 'Diesel (HSD BS VI)', quantity: 25000, amount: 2281500, rate: 91.26 });
  assert.deepEqual([rows[1].doctype, rows[1].module, rows[1].quantity, rows[1].amount, rows[1].rate, rows[1].voucher], ['Issue', 'Vehicle fuel issue', -1628, -147887.52, 90.84, '']);
  assert.equal(dumpFilter(rows, { doctype: 'Issue' }).length, 1);
  assert.equal(dumpFilter(rows, { from: '2026-04-02' }).length, 1);
  assert.equal(dumpFilter(rows, { company: 'CMPL Madhya Pradesh' }).length, 0);
});

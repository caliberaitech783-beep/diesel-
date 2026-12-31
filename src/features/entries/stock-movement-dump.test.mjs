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

test('the stock movement dump stays blank until Show report, its filters are smart search, and Reports lists it as a card', async () => {
  const { stockMovementDumpPage } = await import('./stock-movement-dump.mjs');
  const { reportsPage } = await import('./reports-page.mjs');
  const actor = { role: 'admin', name: 'Test', sites: ['Jayant'] };
  const all = [{ date: '2026-12-01', document: 'CMLL/GRN/JOC/26-27/00001', doctype: 'Receipt', voucher: '', module: 'GRN', location: 'Jayant OC', storage: 'JCS 1', item: 'Diesel (HSD BS VI)', quantity: 10, amount: 900, rate: 90 }];
  const before = stockMovementDumpPage(actor, all, {});
  assert.doesNotMatch(before, /movement<\/h2>|smd-table/);
  assert.match(before, /press Show report/);
  assert.match(before, /<select name="company" multiple size="1" data-smart-multi/);
  assert.match(before, /<select name="item" multiple size="1" data-smart-multi/);
  assert.match(before, /<select name="doctype" multiple size="1" data-smart-multi/);
  const after = stockMovementDumpPage(actor, all, { show: '1' });
  assert.match(after, /1 movement<\/h2>/);
  assert.match(after, /CMLL\/GRN\/JOC\/26-27\/00001/);
  const reports = reportsPage(actor);
  assert.match(reports, /<h1>Reports<\/h1>/);
  assert.match(reports, /href="\/entries\/stock-movement-dump"[^>]*>[^]*<b>Stock Movement Dump<\/b>/);
});

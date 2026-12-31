import assert from 'node:assert/strict';
import test from 'node:test';
import { multiSelect, picks, picked, pickWords } from './report-choices.mjs';
import { pickRows, reportFilters } from './report-page.mjs';
import { dumpFilter } from '../entries/stock-movement-dump.mjs';
import { adviceFilter } from '../entries/payment-advice-report.mjs';
import { accountLedger, accountLedgerPage } from '../entries/account-ledger.mjs';

test('a report filter takes several choices; none ticked means all, and an older single link still works', () => {
  assert.deepEqual([picks(undefined), picks('A'), picks(['A', ' B ', 'A', '', { x: 1 }])], [[], ['A'], ['A', 'B']]);
  assert.deepEqual([picked([], 'A'), picked(['A', 'B'], 'B'), picked('A', 'B'), pickWords(['a', 'b', 'c', 'd', 'e'])], [true, true, false, '5 chosen']);
  const html = multiSelect('site', ['A&B', 'C'], ['C', 'Gone']); assert.match(html, /<select name="site" multiple size="1" data-smart-multi/); assert.match(html, /value="A&amp;B">/); assert.match(html, /value="C" selected/); assert.match(html, /value="Gone" selected/);
  const report = { range: 'day', filters: ['site'] }, rows = [{ site: 'A' }, { site: 'B' }, { site: 'C' }];
  for (const [query, count] of [[{}, 3], [{ site: 'A' }, 1], [{ site: ['A', 'C'] }, 2]]) assert.equal(pickRows(report, rows, reportFilters(report, query, '2026-12-31')).length, count);
  assert.equal(dumpFilter([{ location: 'A', doctype: 'Issue' }, { location: 'B', doctype: 'Receipt' }, { location: 'C', doctype: 'Issue' }], { company: ['A', 'B'], doctype: ['Issue', 'Receipt'] }).length, 2);
  assert.equal(adviceFilter([{ site: 'A', status: 'Draft', amount: 1 }, { site: 'B', status: 'Posted', amount: 1 }, { site: 'B', status: 'Returned', amount: 1 }], { company: ['A', 'B'], status: ['Draft', 'Posted'] }).length, 2);
});

test('the Account Ledger covers several accounts, all accounts, and several locations', () => {
  const voucher = (id, location, dr, cr) => ({ id, type: 'E21', status: 'Posted', day: '2026-12-20', number: 'CMLL/VCH/JOC/26-27/0000' + id, data: { location, narration: 'n', lines: [{ side: 'Dr', account: dr, amount: 100 }, { side: 'Cr', account: cr, amount: 100 }] } });
  const vouchers = [voucher(1, 'Sasti OC', 'INVENTORY DIESEL', 'CREDITOR A'), voucher(2, 'Majri OC', 'FUEL CONSUMPTION', 'INVENTORY DIESEL'), voucher(3, 'Jayant OC', 'FUEL CONSUMPTION', 'CREDITOR A')];
  assert.equal(accountLedger(vouchers, { accounts: ['INVENTORY DIESEL'], from: '2026-12-01', to: '2026-12-31', location: ['Sasti OC', 'Majri OC'] }).rows.length, 2);
  const page = account => accountLedgerPage({ site: 'Jayant', profile: 'entry-0' }, vouchers, { account, show: '1', from: '2026-12-01', to: '2026-12-31' }, { today: '2026-12-31', locations: ['Sasti OC'] });
  assert.match(page(['INVENTORY DIESEL', 'FUEL CONSUMPTION']), /2 accounts: INVENTORY DIESEL, FUEL CONSUMPTION[\s\S]*4 voucher lines/);
  assert.match(page('*'), /All accounts[\s\S]*6 voucher lines/); assert.match(page('INVENTORY DIESEL'), /2 voucher lines/);
});

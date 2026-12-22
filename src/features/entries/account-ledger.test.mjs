import assert from 'node:assert/strict';
import test from 'node:test';
import { accountLedger, accountLedgerPage } from './account-ledger.mjs';
import { reportsPage } from './reports-page.mjs';
import { categories } from './workspace-map.mjs';

const voucher = (id, day, location, lines, extra = {}) => ({ id, type: 'E21', status: 'Posted', day, site: 'Jayant', number: 'CMLL/VCH/JOC/26-27/000' + id, created: day,
  data: { location, narration: 'Being ' + id, lines, ...extra } });
const vouchers = [
  voucher('01', '2026-03-31', 'Jayant OC', [{ side: 'Dr', account: 'INVENTORY DIESEL', amount: 1000 }, { side: 'Cr', account: 'NAYARA ENERGY LIMITED', amount: 1000 }]),
  voucher('02', '2026-04-01', 'Sasti OC', [{ side: 'Dr', account: 'CONSUMPTION DIESEL', amount: 150 }, { side: 'Cr', account: 'INVENTORY DIESEL', amount: 150 }]),
  voucher('03', '2026-04-02', 'Jayant OC', [{ side: 'Dr', account: 'INVENTORY DIESEL', amount: 500 }, { side: 'Cr', account: 'NAYARA ENERGY LIMITED', amount: 500 }], { autoRef: 'CMLL/PB/JOC/26-27/00001' }),
];
const docs = [...vouchers, { id: 'pb', type: 'E8', number: 'CMLL/PB/JOC/26-27/00001', data: { billNo: 'INV-7781' } }];

test('the account ledger has B/F, the other account, the party bill, running Dr/Cr balance and both totals', () => {
  const book = accountLedger(vouchers, { accounts: ['INVENTORY DIESEL'], from: '2026-04-01', to: '2026-04-30' }, { docs });
  assert.equal(book.opening, 1000);
  assert.deepEqual(book.rows.map(row => [row.account, row.cr, row.dr, row.balance]), [['CONSUMPTION DIESEL', 150, 0, 850], ['NAYARA ENERGY LIMITED', 0, 500, 1350]]);
  assert.equal(book.rows[1].bill, 'INV-7781');
  assert.equal(book.closing, 1350);
  assert.equal(accountLedger(vouchers, { accounts: ['INVENTORY DIESEL'], from: '2026-04-01', to: '2026-04-30', location: 'Sasti OC' }).rows.length, 1);
});

test('the Account Ledger page is blank until Refresh, sits in Reports, and the Ledger card left the Workspace', () => {
  const actor = { role: 'admin', name: 'Test', sites: ['Jayant'] };
  const before = accountLedgerPage(actor, vouchers, { account: 'INVENTORY DIESEL' }, { today: '2026-04-30', docs });
  assert.match(before, /press Refresh/); assert.doesNotMatch(before, /al-table/);
  const after = accountLedgerPage(actor, vouchers, { account: 'INVENTORY DIESEL', from: '2026-04-01', to: '2026-04-30', show: '1' }, { today: '2026-04-30', docs });
  assert.match(after, /B\/F/); assert.match(after, /Total \(Excluding Opening\)/); assert.match(after, /Total \(Including Opening\)/);
  assert.match(after, /data-href="\/entries\/record\/03"/); assert.match(after, /Being 02/);
  assert.doesNotMatch(accountLedgerPage(actor, vouchers, { account: 'INVENTORY DIESEL', show: '1', noNarration: '1', from: '2026-04-01', to: '2026-04-30' }, { today: '2026-04-30', docs }), /class="al-narr"/);
  assert.match(reportsPage(actor), /href="\/entries\/account-ledger"/);
  assert.ok(!categories.some(category => (category.reports ?? []).some(report => report.id === 'ledger')));
});

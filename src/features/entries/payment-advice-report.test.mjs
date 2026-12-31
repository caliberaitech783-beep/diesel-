import assert from 'node:assert/strict';
import test from 'node:test';
import { adviceRows, adviceFilter, paymentAdviceReportPage } from './payment-advice-report.mjs';
import { reportsPage } from './reports-page.mjs';
import { menuForUrl } from '../application-access/menu-policy.mjs';

const po = { id: 'po1', type: 'E2', number: 'CMLL/PO/JOC/26-27/00031', status: 'Posted', data: { supplier: 'NAYARA ENERGY LIMITED' }, result: {} };
const advice = (id, status, extra = {}) => ({ id, type: 'E3', site: 'Jayant', day: '2026-12-10', number: 'CMLL/PA/JOC/26-27/000' + id, status, createdBy: 'Ravi K',
  data: { po: 'po1', amount: 100000, mode: 'RTGS', bank: 'SBI Nagpur', narration: 'Advance' }, result: { amount: 100000, tds: 100, net: 99900, tdsRate: 0.1, ...extra } });
const docs = [po, advice('11', 'Draft'), advice('12', 'Awaiting approval'), advice('13', 'Awaiting Treasury'), advice('14', 'Posted', { utr: 'SBIN1234', paymentDate: '2026-12-11', confirmedBy: 'Treasury', paymentVoucher: { id: 'v1', number: 'CMLL/VCH/JOC/26-27/00001' } }),
  advice('15', 'Returned'), advice('16', 'Posted'), advice('17', 'Superseded')];

test('payment advice lines: amounts, PO, status, days waiting and the missing-UTR flag', () => {
  const rows = adviceRows(docs, '2026-12-21');
  assert.equal(rows.length, 6, 'a superseded advice is left out');
  const paid = rows.find(row => row.id === '14'), waiting = rows.find(row => row.id === '13');
  assert.equal(paid.statusLabel, 'Released (paid)'); assert.equal(paid.utr, 'SBIN1234'); assert.equal(paid.days, null); assert.equal(paid.missing, false);
  assert.equal(paid.po, 'CMLL/PO/JOC/26-27/00031'); assert.equal(paid.party, 'NAYARA ENERGY LIMITED'); assert.equal(paid.net, 99900);
  assert.equal(waiting.days, 11); assert.equal(rows.find(row => row.id === '16').missing, true);
  assert.equal(adviceFilter(rows, { status: 'Awaiting Treasury' }).length, 1);
  assert.equal(adviceFilter(rows, { ref: '00031', min: '50000' }).length, 6);
});

test('the payment advice report stays blank until Show report, and Reports lists it', () => {
  const rows = adviceRows(docs, '2026-12-21'), actor = { role: 'admin', name: 'Test', sites: ['Jayant'] };
  const before = paymentAdviceReportPage(actor, rows, {});
  assert.match(before, /press Show report/); assert.doesNotMatch(before, /par-table/);
  assert.match(before, /<select name="party" multiple size="1" data-smart-multi/);
  assert.match(before, /<small>Awaiting Treasury<\/small><b>1<\/b>/);
  const after = paymentAdviceReportPage(actor, rows, { show: '1', status: 'Posted' });
  assert.match(after, /2 payment advices<\/h2>/); assert.match(after, /No UTR/);
  assert.match(reportsPage(actor), /href="\/entries\/payment-advice-report"/);
  for (const path of ['/entries/reports', '/entries/stock-movement-dump', '/entries/payment-advice-report?show=1']) assert.equal(menuForUrl(path), 'Reports');
});

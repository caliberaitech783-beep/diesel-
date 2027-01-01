import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import express from 'express';
import { reports, reportById, reportPath } from './report-catalog.mjs';
import { reportAccess } from './report-access.mjs';
import { reportSource } from './report-sources.mjs';
import { dieselReportPage, firstDay, pickRows, reportFilters } from './report-page.mjs';
import { transferStock } from '../entries/transfer-stock.mjs';
import { reportsPage } from '../entries/reports-page.mjs';
import { menuForUrl, partForUrl, dieselParts } from '../application-access/menu-policy.mjs';
import { openDieselDatabase } from '../../data/database.mjs';
import { createEntriesRouter } from '../entries/routes.mjs';
import { createEntryStore } from '../entries/entry-store.mjs';
import { roleKey } from '../entries/review-masters.mjs';

const today = '2026-12-25';
let n = 0;
const doc = (id, type, day, data, result = {}, extra = {}) => ({ id, type, site: 'Jayant', status: 'Posted', day, created: day + 'T0' + (n++ % 9) + ':00:00.000Z', number: 'CMLL/' + type + '/JOC/26-27/' + id, data, result, createdBy: 'Ravi', ...extra });
const fill = (id, day, shift, vehicle, litres, meters, extra = {}) => doc(id, 'E11', day, { source: 'Manual Entry', location: 'Jayant OC', storage: 'B13', shift, vehicle, litres, ...meters }, { litres, rate: 95, value: litres * 95, lots: [{ ref: 'CMLL/E7/JOC/26-27/g1', date: '2026-12-20', rate: 95, take: litres }] }, extra);
const docs = [
  doc('i1', 'E1', '2026-12-10', {}, { litres: 30000 }), doc('i2', 'E1', '2026-12-24', {}, { litres: 5000 }, { status: 'Saved' }), doc('i3', 'E1', '2026-12-15', {}, { litres: 900 }, { closed: { by: 'A' } }),
  doc('p1', 'E2', '2026-12-11', { indent: 'i1', supplier: 'NAYARA ENERGY LIMITED', tolerance: 0.3 }, { litres: 30000, value: 3000000 }),
  doc('m1', 'E18', '2026-12-13', {}, { orderId: 'p1' }),
  doc('g1', 'E7', '2026-12-14', { po: 'p1', receivingSite: 'Jayant OC', supplier: 'NAYARA ENERGY LIMITED', transporter: 'ANGEL LOGISTICS', storage: [{ storage: 'B13', litres: 29800 }] }, { invoiceLitres: 30000, received: 29800, accepted: 29800, landedRate: 100, freightCost: 6000, vehicle: 'GJ12AZ4410' }),
  doc('b1', 'E8', '2026-12-16', { grn: 'g1', billDate: '2026-11-05', party: 'NAYARA ENERGY LIMITED' }, { supplier: 'NAYARA ENERGY LIMITED', pbAmount: 2980000, tds: 2980, tdsOn: 2980000, netBalance: 2977020, amount: 2980000 }),
  doc('a1', 'E3', '2026-12-17', {}, { supplier: 'NAYARA ENERGY LIMITED', amount: 1000000, tds: 0, paymentDate: '2026-12-18', allocations: [{ reference: 'b1', kind: 'Bill', po: 'p1', amount: 1000000 }] }),
  fill('f0', '2026-12-23', 'Evening', 'V-335', 100, { kmr: 1000, hmr: 10 }), fill('f1', '2026-12-24', 'Morning', 'V-335', 107, { kmr: 1142 }), fill('f2', '2026-12-24', 'Evening', 'V-335', 93, { kmr: 1272 }), fill('f3', '2026-12-25', 'Morning', 'V-335', 50, { kmr: 91272 }),
  fill('x0', '2026-12-23', 'Morning', 'EX-7', 10, { hmr: 100 }), fill('x1', '2026-12-24', 'Morning', 'EX-7', 168, { hmr: 108 }), fill('x2', '2026-12-24', 'Evening', 'EX-7', 192, { hmr: 118 }),
  doc('s1', 'E11', '2026-12-24', { source: 'Manual Entry', location: 'Sasti OC', storage: 'T23', shift: 'Morning', vehicle: 'S-1', litres: 5, kmr: 5 }, { litres: 5, lots: [] }, { site: 'Sasti' }),
  doc('j1', 'E22', '2026-12-22', { location: 'Jayant OC', remarks: 'Dip' }, { adjustment: 'Decrease', litres: 60, amount: 6000, allocations: [{ storage: 'B13', litres: 60, lots: [{ ref: 'CMLL/E7/JOC/26-27/g1', date: '2026-12-14', rate: 100, take: 60 }] }] }),
  doc('d1', 'E23', '2026-12-22', { party: 'ANGEL LOGISTICS', reason: 'Shortage' }, { amount: 500 }),
  doc('t1', 'E19', '2026-12-21', { toSite: 'Jayant OC', fromSite: 'Sasti OC', litres: 100 }, { dispatch: { decision: 'approve', qty: 100, date: '2026-12-21', storage: 'B13', lots: [{ ref: 'CMLL/E7/JOC/26-27/g1', date: '2026-12-14', rate: 100, take: 100 }] } }, { status: 'In transit' }),
  doc('fr', 'E9', '2026-12-20', { party: 'HALAR', trips: [] }, { freight: 1000, tds: 20, tdsOn: 1000, net: 980, reachedQty: 500, trips: [{ grnNo: 'z' }] }),
];
const storages = [{ code: 'B13', name: '', kind: 'Bowser', loc: 'Jayant OC', site: 'jayant', min: 500, capacity: 40000 }];
const log = []; transferStock(docs, { log }); storages[0].site = log[0].site;
const source = (sites = null) => reportSource({ docs, movements: log, sites, today, storages, vehicles: [{ no: 'V-335', type: 'Dumper' }, { no: 'EX-7', type: 'Excavator' }],
  rates: [{ location: 'A', supplier: 'N', depot: 'J', from: '2026-12-01', to: '2026-12-15', diesel: 110, net: 110 }, { location: 'A', supplier: 'N', depot: 'J', from: '2026-12-16', to: '', diesel: 109, net: 109 }, { location: 'A', supplier: 'B', depot: 'M', from: '2026-12-16', to: '', diesel: 111, net: 111 }],
  approvalOf: row => row.id === 'p1' ? { status: 'approved', requested_at: '2026-12-11T04:00:00Z', decided_at: '2026-12-11T06:30:00Z', decided_by: 'Suyog' } : null });
const build = (id, query = {}, from = source()) => reportById(id).build(from, reportFilters(reportById(id), query, today));

test('vehicle average: opening and closing readings, and a line for each meter of a vehicle that has both', () => {
  const two = (id, day, shift, litres, kmr, hmr) => ({ ...docs.find(row => row.id === 'x1'), id, day, date: day, data: { ...docs.find(row => row.id === 'x1').data, shift, vehicle: 'G-9', litres, kmr, hmr } });
  const from = reportSource({ docs: [two('g0', '2026-12-23', 'Morning', 10, 500, 50), two('g1', '2026-12-24', 'Morning', 40, 560, 58), two('g2', '2026-12-24', 'Evening', 60, 600, 70)], movements: [], sites: null, today, storages, vehicles: [{ no: 'G-9', type: 'Grader' }], rates: [], approvalOf: () => null });
  const rows = build('vehicle-average', { from: '2026-12-24', to: '2026-12-24' }, from), [hours, km] = rows;
  assert.deepEqual(rows.map(row => [row.meter, row.unit, row.second === true]), [['HMR', 'L/hr', false], ['KMR', 'km/L', true]]);
  assert.deepEqual([hours.mOpen, hours.mClose, hours.mRun, hours.eOpen, hours.eClose, hours.eRun, hours.dOpen, hours.dClose, hours.dRun, hours.dLitres, hours.dAvg], [50, 58, 8, 58, 70, 12, 50, 70, 20, 100, 5]);
  assert.deepEqual([km.mOpen, km.mClose, km.eOpen, km.eClose, km.dOpen, km.dClose, km.dRun, km.dLitres, km.dAvg], [500, 560, 560, 600, 500, 600, 100, 100, 1]);
  const report = reportById('vehicle-average');
  assert.equal(report.cards(rows)[1][1], 100, 'the litres of a vehicle with two lines are counted once');
  for (const key of ['mOpen', 'mClose', 'eOpen', 'eClose', 'dOpen', 'dClose', 'meter']) assert.ok(report.columns.some(column => column.key === key), key);
});

test('vehicle average: Morning, Evening and the full day in one line, km/L for a dumper and L/hr for a machine', () => {
  const rows = build('vehicle-average', { from: '2026-12-24', to: '2026-12-24' }, source(['Jayant'])), dumper = rows.find(row => row.vehicle === 'V-335'), machine = rows.find(row => row.vehicle === 'EX-7');
  assert.equal(rows.length, 2, 'another site is left out, and one date needs no period total');
  assert.deepEqual([dumper.mRun, dumper.mLitres, dumper.mAvg, dumper.eRun, dumper.eAvg, dumper.dRun, dumper.dLitres, dumper.dAvg, dumper.unit], [142, 107, 1.33, 130, 1.4, 272, 200, 1.36, 'km/L']);
  assert.deepEqual([machine.mAvg, machine.eAvg, machine.dRun, machine.dAvg, machine.unit], [21, 19.2, 18, 20, 'L/hr']);
  const wide = build('vehicle-average', { from: '2026-12-24', to: '2026-12-25' }), wrong = wide.find(row => row.date === '2026-12-25'), total = wide.find(row => row.total && row.vehicle === 'V-335');
  assert.deepEqual([wrong.dRun, wrong.dAvg, wrong.dLitres, wrong.note], [null, null, 50, 'Check reading · Morning'], 'an impossible running gives no average');
  assert.deepEqual([total.dAvg, total.dLitres, total.note], [1.36, 200, '1 filling without a usable reading left out']);
});

test('stock: the daily summary and the storage stock agree with the stock book', () => {
  const [row] = build('daily-summary', { from: '2026-12-24', to: '2026-12-24' }, source(['Jayant'])), [tank] = build('storage-stock', { to: '2026-12-24' });
  assert.deepEqual([row.opening, row.received, row.issued, row.closing], [29800 - 60 - 110 - 100, 0, 560, 29800 - 60 - 110 - 100 - 560]);
  assert.equal(row.opening + row.received - row.issued + row.transfer + row.adjusted, row.closing); assert.equal(row.waiting, 1);
  assert.deepEqual([tank.stock, tank.room], [row.closing, 40000 - row.closing]);
  const [loss] = build('transit-loss'); assert.deepEqual([loss.short, loss.shortPercent, loss.value, loss.note], [200, 0.67, 20000, 'Over tolerance, no debit note']);
  assert.deepEqual(build('transfer-reconciliation').map(line => [line.status, line.transit, line.note]), [['On the way', 4, 'On the way over 2 days']]);
  assert.deepEqual(build('adjustments').map(line => [line.kind, line.litres, line.value]).sort(), [['Debit note', null, 500], ['Stock decrease', -60, -6000]].sort());
});

test('buying and accounts: where an indent waits, what is still owed and how old it is', () => {
  const track = Object.fromEntries(build('indent-tracker').map(row => [row.id, row]));
  assert.deepEqual([track.i1.stage, track.i1.waited, track.i2.stage, track.i3.stage], ['Payment advice', 9, 'Indent approval', 'Indent closed']);
  const [order] = build('po-reconciliation'); assert.deepEqual([order.received, order.balance, order.billed, order.paid, order.status], [29800, 0, 2980000, 1000000, 'To pay']);
  const owed = build('supplier-outstanding'), nayara = owed.find(row => row.party.startsWith('NAYARA')), angel = owed.find(row => row.party.startsWith('ANGEL'));
  assert.deepEqual([nayara.balance, nayara.a99, nayara.oldest], [1977020, 1977020, '2026-11-05']); assert.deepEqual([angel.balance, angel.advance], [0, 500]);
  assert.deepEqual(build('freight').map(row => [row.transporter, row.trips, row.rate, row.pending]), [['HALAR', 1, 2, 0], ['ANGEL LOGISTICS', 0, null, 1]]);
  assert.deepEqual(build('tds-register').map(row => [row.kind, row.tds]), [['Freight bill', 20], ['Purchase bill', 2980]]);
  assert.deepEqual(build('approval-time').map(row => [row.kind, row.hours, row.by]), [['Purchase order', 2.5, 'Suyog']]);
  assert.deepEqual(build('rate-trend').map(row => [row.date, row.net, row.change, row.cheapest]), [['2026-12-16', 109, -1, 'Cheapest'], ['2026-12-16', 111, null, ''], ['2026-12-01', 110, null, '']]);
});

test('every report opens blank, then with its lines; only known ticks open them; the Reports page lists them', () => {
  const actor = { id: 'a', site: 'Jayant', role: 'admin', name: 'Test' }, list = reportsPage(actor);
  assert.deepEqual(Object.keys(reportAccess).sort(), reports.map(report => report.id).sort());
  for (const report of reports) {
    const before = dieselReportPage(actor, report, source(), {}), after = dieselReportPage(actor, report, source(), { show: '1', from: '2026-04-01' });
    // No quick date buttons (Today, Yesterday, Last 7 days, This month, This FY): the dates are typed in the two date boxes.
    assert.doesNotMatch(before + after, /dr-quick|>Yesterday<|>Last 7 days<|>This FY</, report.id);
    assert.match(before, /press Show report/); assert.doesNotMatch(before, /dr-table/, report.id);
    assert.match(after, /<tr data-at="0"/, report.id); assert.doesNotMatch(after, />(NaN|undefined|null|\[object Object\])</, report.id);
    for (const key of [...report.filters, ...report.totals]) assert.ok((report.id === 'transfer-reconciliation' && key === 'site') || report.columns.some(column => column.key === key), report.id + ' ' + key);
    assert.ok(list.includes('href="' + reportPath(report.id) + '"')); assert.equal(menuForUrl(reportPath(report.id)), 'Reports');
    assert.ok(dieselParts.Reports.map(part => 'Reports › ' + part).includes(partForUrl(reportPath(report.id))));
  }
  assert.deepEqual(['day', 'month', 'quarter', 'year'].map(range => firstDay(range, '2026-02-10')), ['2026-02-10', '2026-02-01', '2026-01-01', '2025-04-01']);
  const report = reportById('issue-register'), f = reportFilters(report, { from: '2026-12-25', to: '2026-12-24', vehicle: 'EX-7' }, today);
  assert.deepEqual([f.from, f.to, pickRows(report, report.build(source(), f), f).length], ['2026-12-24', '2026-12-25', 2]);
});

test('the reports are served from the saved entries', async t => {
  const db = openDieselDatabase(':memory:'); createEntryStore(db);
  for (const row of docs) db.prepare('INSERT INTO entry_review_docs VALUES(?,?)').run(row.id, JSON.stringify({ rev: 1, ...row }));
  const app = express(), role = roleKey('Bowser operator'); app.use((req, res, next) => { req.dieselActor = { site: 'Jayant', profile: role, id: 'Jayant-' + role, businessDay: today }; next(); });
  app.use('/entries', createEntriesRouter(db, { readFleet: async () => ({ equipment: [{ door: 'V-335', category: 'Dumper' }], drivers: [] }) }));
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening'); t.after(async () => { await new Promise(resolve => server.close(resolve)); db.close(); });
  for (const report of reports) assert.equal((await fetch('http://127.0.0.1:' + server.address().port + reportPath(report.id) + '?show=1')).status, 200, report.id);
  assert.equal((await fetch('http://127.0.0.1:' + server.address().port + '/entries/report/nothing')).status, 404);
});

test('the hosted page gives the reports the saved masters, and Rate Trend the Rate Master', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(new URL('../entries/hosted-review.mjs', import.meta.url), 'utf8');
  assert.match(source, /readDieselRates && \(\['\/new\/E2','\/report\/rate-trend'\]\.includes\(req\.path\)/);
  assert.match(source, /\(new\|record\|material-in\|payment\|report\)/);
});

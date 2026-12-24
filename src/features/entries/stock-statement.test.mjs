import assert from 'node:assert/strict';
import test from 'node:test';
import { transferStock } from './transfer-stock.mjs';
import { stockStatement, statementStorages } from './stock-statement.mjs';
import { stockStatementPage } from './stock-statement-page.mjs';
import { canonicalSite } from '../pulse-masters/site-names.mjs';

const lot = { ref: 'CMLL/GRN/IND/26-27/001', date: '2026-12-01', rate: 90 };
const docs = [
  { id: 'g', type: 'E7', status: 'Posted', site: 'Majri OC', day: '2026-12-01', number: 'CMLL/GRN/26-27/001', created: '1',
    data: { supplier: 'NAYARA ENERGY LIMITED', receivingSite: 'Majri OC', storage: [{ storage: 'B12', litres: 1000 }] }, result: { landedRate: 90 } },
  { id: 'i', type: 'E11', status: 'Posted', site: 'Majri OC', day: '2026-12-03', number: 'CMLL/DCE/26-27/001', created: '2',
    data: { location: 'Majri OC', storage: 'B12', vehicle: 'V-335' }, result: { lots: [{ ...lot, take: 300 }] } },
  { id: 't', type: 'E20', status: 'Posted', site: 'Majri OC', day: '2026-12-05', number: 'CMLL/IT/26-27/001', created: '3',
    data: { place: 'Majri OC', fromStorage: 'B12', transfers: JSON.stringify([{ to: 'T01', litres: 200 }]) }, result: { litres: 200, lots: [{ ...lot, take: 200 }] } },
  { id: 'd', type: 'E11', status: 'Draft', site: 'Majri OC', day: '2026-12-04', data: { location: 'Majri OC', storage: 'B12' }, result: { lots: [{ ...lot, take: 50 }] } },
];
const bowser = { code: 'B12', reg: 'MH34BZ4428', name: '', kind: 'Mobile Bowser', loc: 'Majri OC', site: canonicalSite('Majri OC'), min: 600 };

test('every saved movement in or out of a storage is logged with its document, party and value', () => {
  const log = [];
  const stock = transferStock(docs, { log });
  assert.deepEqual(log.map(move => [move.date, move.storage, move.type, move.doc, move.party, move.qty, move.value]), [
    ['2026-12-01', 'B12', 'GRN', 'CMLL/GRN/IND/26-27/001', 'NAYARA ENERGY LIMITED', 1000, 90000],
    ['2026-12-03', 'B12', 'Diesel Issue', 'CMLL/DCE/IND/26-27/001', 'V-335', -300, -27000],
    ['2026-12-05', 'B12', 'Internal Transfer Out', 'CMLL/IT/IND/26-27/001', 'To T01', -200, -18000],
    ['2026-12-05', 'T01', 'Internal Transfer In', 'CMLL/IT/IND/26-27/001', 'From B12', 200, 18000],
  ]);
  assert.equal(Object.values(stock)[0].B12[0].qty, 500, 'the stock book itself is unchanged by logging');
});

test('the statement gives opening, stock in, stock out and closing for the period, with the balance after each movement', () => {
  const log = []; transferStock(docs, { log });
  const period = stockStatement(log, bowser, '2026-12-02', '2026-12-05');
  assert.deepEqual([period.opening, period.stockIn, period.stockOut, period.closing], [
    { qty: 1000, value: 90000 }, { qty: 0, value: 0 }, { qty: 500, value: 45000 }, { qty: 500, value: 45000 }]);
  assert.equal(period.low, true, 'closing 500 L is below the 600 L minimum');
  assert.deepEqual(period.lines.map(line => line.balance), [700, 500]);
  const whole = stockStatement(log, bowser, '2026-12-01', '2026-12-31');
  assert.deepEqual([whole.opening.qty, whole.stockIn.qty, whole.stockOut.qty, whole.closing.qty], [0, 1000, 500, 500]);
});

test('inventory opening from the old software is opening stock, not stock in, even when dated inside the period', () => {
  const move = (date, type, qty) => ({ site: bowser.site, storage: 'B12', date, type, qty, value: qty * 100, doc: type });
  const log = [move('2026-12-19', 'Opening', 503.55), move('2026-12-20', 'GRN', 1000.5), move('2026-12-21', 'Diesel Issue', -100.25)];
  const r = stockStatement(log, bowser, '2026-12-19', '2026-12-23');
  assert.deepEqual([r.opening.qty, r.stockIn.qty, r.stockOut.qty, r.closing.qty], [503.55, 1000.5, 100.25, 1403.8]);
  assert.deepEqual(r.lines.map(line => [line.type, line.balance]), [['GRN', 1504.05], ['Diesel Issue', 1403.8]]);
  assert.equal(r.broughtIn.length, 1);
  assert.equal(stockStatement(log, bowser, '2026-12-01', '2026-12-18').closing.qty, 0, 'not counted before its own date');
  const later = stockStatement(log, bowser, '2026-12-21', '2026-12-23');
  assert.deepEqual([later.opening.qty, later.broughtIn.length], [1504.05, 0]);
});

test('storages come from the active Storage Location Master rows', () => {
  const rows = [{ 'Storage Loc Code': 'B12', 'Storage Loc. Name': 'B12', Location: 'Majri OC', 'Storage type': 'Mobile Bowser', 'Minimum level (L)': '600', 'Bowser registration No.': 'MH34BZ4428' },
    { 'Storage Loc Code': 'OLD', Location: 'Majri OC', Status: 'Inactive' }];
  assert.deepEqual(statementStorages(rows), [bowser]);
});

test('the Stock Statement page follows the template and starts with nothing chosen', () => {
  const html = stockStatementPage({ id: 'x', site: 'Majri OC', businessDay: '2026-12-09', employee: { name: 'Rahul Patil' } }, [], [bowser]);
  for (const text of ['<h1>Stock Statement</h1>', 'Stores · Stock Report', 'Storage Location', 'Quantity &amp; Value', 'Export to Excel', 'Reset Filters', '/entries/assets/stock-statement.js'])
    assert.ok(html.includes(text), text);
  assert.match(html, /<select id="ss-loc"><option value="">All locations<\/option><option>Majri OC<\/option><\/select>/);
  assert.match(html, /<input type="date" id="ss-from" max="2026-12-09">/);
});

test('the stock an entry form offers always equals the Stock Statement, whatever order issues and transfers were dated in', () => {
  const site = canonicalSite('Sasti OC'), held = (stock, code) => (stock[site]?.[code] ?? []).reduce((sum, row) => sum + row.qty, 0);
  const grn = { id: 'g', type: 'E7', status: 'Posted', site: 'Sasti OC', day: '2026-12-20', number: 'G1', created: '1', data: { receivingSite: 'Sasti OC', storage: [{ storage: 'SCS', litres: 9000 }] }, result: { landedRate: 100 } };
  const source = { ref: 'G1', date: '2026-12-20', rate: 100 };
  const move = (id, day, created, litres) => ({ id, type: 'E20', status: 'Posted', site: 'Sasti OC', day, number: id, created, data: { place: 'Sasti OC', fromStorage: 'SCS', transfers: [{ to: 'T27', litres }] }, result: { litres, lots: [{ ...source, take: litres }] } });
  const issue = (id, day, created, take, ref = source) => ({ id, type: 'E11', status: 'Posted', site: 'Sasti OC', day, number: id, created, data: { location: 'Sasti OC', storage: 'T27', vehicle: 'V' }, result: { lots: [{ ...ref, take }] } });
  const check = (docs, litres, message) => {
    const log = [], stock = transferStock(docs, { log });
    const statement = stockStatement(log, { site, code: 'T27', min: 0 }, '2026-12-24', '2026-12-24').closing.qty;
    assert.equal(statement, litres, message + ' (statement)'); assert.equal(Math.round(held(stock, 'T27') * 100) / 100, litres, message + ' (form)');
  };
  check([grn, move('t', '2026-12-24', '2', 7000), issue('i', '2026-12-23', '3', 370)], 6630, 'an issue dated before the transfer that brought its diesel');
  check([grn, move('t', '2026-12-24', '5', 7000), issue('i', '2026-12-24', '2', 74)], 6926, 'an issue first saved before the transfer and edited after it');
  check([grn, move('t', '2026-12-23', '2', 100), issue('i', '2026-12-23', '3', 150), move('u', '2026-12-24', '4', 500)], 450, 'partly covered by the lot, the rest by the next transfer');
  check([grn, move('t', '2026-12-23', '2', 1000), issue('i', '2026-12-24', '3', 40, { ref: 'GONE', date: '2026-12-01', rate: 90 })], 960, 'issued from a lot that is no longer there');
});

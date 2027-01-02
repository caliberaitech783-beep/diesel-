import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import { openDieselDatabase } from '../../data/database.mjs';
import { createEntryStore } from './entry-store.mjs';
import { createEntriesRouter } from './routes.mjs';
import { businessDay } from './entry-rules.mjs';
import { roleKey } from './review-masters.mjs';
import { chargeableTransporters } from './chargeable-issue.mjs';
import { transferStock } from './transfer-stock.mjs';
import { partForUrl } from '../application-access/menu-policy.mjs';
import { fuelFills } from '../diesel-reports/fuel-fills.mjs';
import { reportSource } from '../diesel-reports/report-sources.mjs';

const stockMovements = all => { const log = []; transferStock(all, { log }); return log; };
const day = businessDay(), profile = roleKey('Bowser operator'), at = 'Jayant-' + profile, party = chargeableTransporters()[0].name;
const supervisor = { site: 'Jayant', profile, id: at, requestedBy: 'Ravi Supervisor', supervisor: true }, office = { site: 'Jayant', profile, id: at, requestedBy: 'Asha Office' };
async function open(t) {
  const db = openDieselDatabase(':memory:'), store = createEntryStore(db);
  db.prepare('INSERT INTO entry_review_docs VALUES(?,?)').run('grn', JSON.stringify({ id: 'grn', type: 'E7', site: 'Jayant', status: 'Posted', number: 'CMLL/GRN/JOC/26-27/00001', day, created: new Date(Date.parse(day) - 3600e3).toISOString(), rev: 1,
    data: { receivingSite: 'Jayant OC', storage: [{ storage: 'B13', litres: 1000 }] }, result: { landedRate: 117.75 } }));
  const who = { as: office }, app = express(); app.use((req, res, next) => { req.dieselActor = { ...who.as, businessDay: day }; if (who.rights) req.dieselRights = who.rights; next(); });
  app.use('/entries', createEntriesRouter(db, { readFleet: async () => ({ equipment: [], drivers: [] }) }));
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening'); t.after(async () => { await new Promise(resolve => server.close(resolve)); db.close(); });
  const origin = 'http://127.0.0.1:' + server.address().port, saved = id => JSON.parse(db.prepare('SELECT document FROM entry_review_docs WHERE id=?').get(id).document);
  const post = async (path, body) => { const response = await fetch(origin + '/entries' + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ actor: at, ...body }) }); return { ...await response.json(), code: response.status }; };
  const get = async path => (await fetch(origin + '/entries' + path)).text();
  const save = async (data = {}, id = randomUUID(), extra = {}) => ({ ...await post('/record/' + id, { type: 'E25', action: 'Submit', rev: 0, day, data: { documentType: 'CHARGEABLE CONSUMPTION', location: 'Jayant OC', storage: 'B13', party, vehicle: 'MH34 AB 1234', driver: 'Ramesh', litres: 100, rate: 125, ...data }, ...extra }), id });
  const vouchers = () => store.everyEntry().filter(row => row.type === 'E21' && row.status === 'Posted');
  const stock = () => transferStock(store.everyEntry());
  return { db, store, who, saved, post, get, save, vouchers, stock };
}
const lines = doc => doc.data.lines.map(line => [line.side, line.account, line.amount]);

test('diesel charged above our cost: the transporter is debited in full, stock credited at FIFO, the rest credited to FUEL CONSUMPTION', async t => {
  const { saved, get, save, vouchers, store } = await open(t);
  const form = await get('/new/E25');
  for (const text of ['Diesel Chargeable Issue', 'CHARGEABLE CONSUMPTION', 'Transporter Name', 'Rate (₹/L)', 'chargeable-issue.js', party.replace(/&/g, '&amp;')]) assert.ok(form.includes(text), text);
  assert.match(form, /name="location"[\s\S]*name="day"[\s\S]*name="documentType"[\s\S]*Diesel and Charge[\s\S]*name="storage"[\s\S]*name="litres"/); assert.doesNotMatch(form, /Market Rate/);
  assert.doesNotMatch(form, /name="(kmr|hmr|shift)"|value="Save draft"/);
  const made = await save(); assert.equal(made.code, 200, made.error);
  const doc = saved(made.id), [voucher] = vouchers();
  assert.match(doc.number, /^CMLL\/DCI\//); assert.deepEqual([doc.status, doc.result.amount, doc.result.value, doc.result.difference], ['Posted', 12500, 11775, 725]);
  assert.deepEqual(lines(voucher), [['Dr', party, 12500], ['Cr', 'INVENTORY DIESEL', 11775], ['Cr', 'FUEL CONSUMPTION', 725]]);
  assert.deepEqual([voucher.result.total, voucher.data.voucherType, voucher.day, doc.result.voucher.id], [12500, 'Consumption', day, voucher.id]);
  const move = stockMovements(store.everyEntry()).find(row => row.type === 'Chargeable Issue'); assert.deepEqual([move.qty, move.storage], [-100, 'B13']); assert.ok(move.party.includes(party));
  const page = await get('/record/' + made.id); assert.match(page, /Stock Taken/); assert.ok(page.includes(voucher.number)); assert.match(page, /725\.00 Cr/);
  assert.match(await get('/type/E25'), /DCI/);
  // It is no vehicle of ours, so the Vehicle Average Report does not count it.
  assert.equal(fuelFills(reportSource({ docs: store.everyEntry(), sites: ['Jayant'], vehicles: [], today: day, storages: [] })).length, 0);
});

test('below our cost the difference is debited, and at our cost there is no difference line', async t => {
  const { save, vouchers } = await open(t);
  assert.equal((await save({ rate: 115 })).code, 200); assert.equal((await save({ rate: 117.75 })).code, 200);
  const all = vouchers().map(lines);
  assert.ok(all.some(row => JSON.stringify(row) === JSON.stringify([['Dr', party, 11500], ['Dr', 'FUEL CONSUMPTION', 275], ['Cr', 'INVENTORY DIESEL', 11775]])));
  assert.ok(all.some(row => JSON.stringify(row) === JSON.stringify([['Dr', party, 11775], ['Cr', 'INVENTORY DIESEL', 11775]])));
});

test('refused: a transporter not in the Account Master, more than the stock, a missing box, a location or storage not listed', async t => {
  const { save, vouchers } = await open(t);
  for (const [data, words] of [[{ party: 'Unknown Roadlines' }, /not in the Account Master/], [{ litres: 1000.5 }, /Not enough stock in B13/], [{ driver: '' }, /Driver/], [{ rate: 0 }, /rate/i], [{ documentType: 'CONSUMPTION' }, /always CHARGEABLE/], [{ location: 'Nowhere' }, /not one of your locations/], [{ storage: 'ZZ9' }, /not listed/]]) {
    const refused = await save(data); assert.equal(refused.code, 422, JSON.stringify(data)); assert.match(refused.error, words);
  }
  assert.equal((await save({}, undefined, { action: 'Save draft' })).code, 422); assert.equal(vouchers().length, 0);
});

test('a supervisor’s chargeable issue waits without asking for stock; posting it needs the stock and makes the voucher', async t => {
  const { who, saved, post, get, save, vouchers } = await open(t); who.as = supervisor;
  const made = await save({}, undefined, { hold: false }); assert.deepEqual([made.code, saved(made.id).status, vouchers().length], [200, 'Pending posting', 0], made.error);
  const over = await save({ litres: 950 }); assert.equal(over.code, 200, over.error); assert.equal(saved(over.id).result.lots, undefined); assert.equal(saved(over.id).result.amount > 0, true);
  assert.match(await get('/new/E25'), / data-waits/);
  assert.equal((await post('/fuel-issue/post', { items: [{ id: made.id, rev: 1 }] })).code, 403);
  who.as = office; const list = await get('/fuel-issue/pending'); assert.match(list, /Chargeable · /);
  const done = await post('/fuel-issue/post', { items: [{ id: made.id, rev: saved(made.id).rev }] });
  assert.deepEqual([done.posted, saved(made.id).status, saved(made.id).postedBy.by, vouchers().length], [[made.id], 'Posted', 'Asha Office', 1]);
  const refused = await post('/fuel-issue/post', { items: [{ id: over.id, rev: saved(over.id).rev }] }); assert.match(refused.kept[0].reason, /Not enough stock in B13/); assert.equal(saved(over.id).status, 'Pending posting');
});

test('an edit replaces the voucher and the stock taken; a delete gives the litres back and takes the voucher out', async t => {
  const { saved, post, get, save, vouchers, store } = await open(t), made = await save();
  const out = () => stockMovements(store.everyEntry()).filter(row => row.type === 'Chargeable Issue').reduce((sum, row) => sum + row.qty, 0);
  const edit = await post('/record/' + made.id + '/edit', {}); assert.equal(edit.code, 200, edit.error);
  const form = await get(edit.url.replace('/entries', '')); assert.match(form, /data-reopen="true"/); assert.match(form, /name="litres"[^>]*value="100"/);
  const fixed = await save({ litres: 60 }, made.id, { rev: saved(made.id).rev, reopen: true }); assert.equal(fixed.code, 200, fixed.error);
  assert.deepEqual([vouchers().length, vouchers()[0].data.lines[0].amount, out()], [1, 7500, -60]);
  assert.match(store.history(made.id).at(-1).action, /Corrected: litres 100 → 60/);
  const removed = await post('/record/' + made.id + '/delete', { reason: 'Wrong entry' }); assert.equal(removed.code, 200, removed.error);
  assert.deepEqual([vouchers().length, out()], [0, 0]);
});

test('it follows the Vehicle fuel issue tick in Pulse, and its card is beside it in the Workspace', async t => {
  const { who, get, save } = await open(t), part = 'All entries › Vehicle fuel issue';
  assert.equal(partForUrl('/entries/new/E25'), part);
  assert.match(await get('/workspace'), /(new|start)\/E11[\s\S]*(new|start)\/E25/);
  who.rights = ['All entries', part, part + ' › Create']; assert.equal((await save()).status, 'Pending posting');
  who.rights = ['All entries', part, part + ' › Edit']; assert.equal((await save()).code, 403);
});

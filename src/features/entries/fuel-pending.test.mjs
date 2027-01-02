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
import { postRestoredOnce } from './restore-entries.mjs';

const day = businessDay(), profile = roleKey('Bowser operator'), at = 'Jayant-' + profile;
const supervisor = { site: 'Jayant', profile, id: at, requestedBy: 'Ravi Supervisor', supervisor: true }, office = { site: 'Jayant', profile, id: at, requestedBy: 'Asha Office' };
async function open(t, options = {}) {
  const db = openDieselDatabase(':memory:'), store = createEntryStore(db);
  db.prepare('INSERT INTO entry_review_docs VALUES(?,?)').run('grn', JSON.stringify({ id: 'grn', type: 'E7', site: 'Jayant', status: 'Posted', number: 'CMLL/GRN/JOC/26-27/00001', day, created: new Date(Date.parse(day) - 3600e3).toISOString(), rev: 1,
    data: { receivingSite: 'Jayant OC', storage: [{ storage: 'B13', litres: 1000 }] }, result: { landedRate: 95 } }));
  const who = { as: supervisor }, app = express(); app.use((req, res, next) => { req.dieselActor = { ...who.as, businessDay: day }; if (who.rights) req.dieselRights = who.rights; next(); });
  app.use('/entries', createEntriesRouter(db, { readFleet: async () => ({ equipment: [{ door: 'V-335', category: 'Dumper', currentLocation: 'Jayant OC' }, { door: 'T-10', category: 'Excavator', currentLocation: 'Jayant OC' }], drivers: [] }), ...options }));
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening'); t.after(async () => { await new Promise(resolve => server.close(resolve)); db.close(); });
  const origin = 'http://127.0.0.1:' + server.address().port, saved = id => JSON.parse(db.prepare('SELECT document FROM entry_review_docs WHERE id=?').get(id).document);
  const post = async (path, body) => { const response = await fetch(origin + '/entries' + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ actor: at, ...body }) }); return { ...await response.json(), code: response.status }; };
  const get = async path => (await fetch(origin + '/entries' + path)).text();
  const save = (data, id = randomUUID(), extra = {}) => post('/record/' + id, { type: 'E11', action: 'Submit', rev: 0, day, data: { source: 'Manual Entry', location: 'Jayant OC', shift: 'Morning', vehicle: 'V-335', storage: 'B13', litres: 100, kmr: 1000, time: '06:00', ...data }, ...extra }).then(answer => ({ ...answer, id }));
  return { db, store, who, saved, post, get, save, vouchers: () => store.everyEntry().filter(row => row.type === 'E21' && row.status === 'Posted').length, form: async () => JSON.parse((await get('/new/E11')).match(/id="fir-data">([\s\S]*?)<\/script>/)[1]) };
}

test('a supervisor’s entry waits with its reading, without taking stock; the office posts it and the voucher is made', async t => {
  const { who, saved, post, get, save, vouchers, form } = await open(t);
  const first = await save({}, undefined, { hold: false }), second = await save({ kmr: 1100, litres: 50, shift: 'Evening' });
  assert.deepEqual([first.code, first.status, saved(first.id).status, first.entry.pending], [200, 'Pending posting', 'Pending posting', true], 'the page cannot ask for posting');
  assert.equal(vouchers(), 0); assert.equal(saved(second.id).result.runKm, 100, 'the next entry reads on from the waiting one');
  const page = await form(); assert.deepEqual([page.storages['Jayant OC'].find(row => row.code === 'B13').stock, page.waiting, page.mayPost], [1000, 2, false]);
  // The supervisor works in Manual Entry alone: the other tabs are hidden and their pages refused.
  assert.match(await get('/new/E11'), /id="pages" role="tablist" hidden/);
  for (const path of ['/fuel-issue/pending', '/fuel-issue/cards', '/fuel-issue/card/x', '/fuel-issue/card/x.pdf', '/fuel-issue/card/x/scan/0']) assert.match(await get(path), /Manual Entry only/, path);
  assert.equal((await post('/fuel-issue/read-card', {})).code, 403);
  assert.equal((await post('/fuel-issue/post', { items: [{ id: first.id, rev: 1 }] })).code, 403); assert.equal(vouchers(), 0);
  who.as = office;
  const list = await get('/fuel-issue/pending'); assert.match(list, /Pending for Posting <b>2<\/b>/); assert.match(list, /data-fp-post/); assert.doesNotMatch(list, /Return/); assert.match(list, /Ravi Supervisor/);
  assert.equal(JSON.parse(await get('/pending.json')).fuel, 2);
  const done = await post('/fuel-issue/post', { items: [{ id: second.id, rev: saved(second.id).rev }, { id: first.id, rev: 99 }] });
  assert.deepEqual([done.posted, done.kept.length], [[second.id], 1]); assert.match(done.kept[0].reason, /changed after this page was opened/);
  assert.deepEqual([saved(second.id).status, saved(second.id).postedBy.by, saved(second.id).createdBy, vouchers()], ['Posted', 'Asha Office', 'Ravi Supervisor', 1]);
  assert.match((await post('/fuel-issue/post', { items: [{ id: second.id, rev: 1 }] })).kept[0].reason, /no longer waiting/); assert.equal(vouchers(), 1);
  assert.match(await get('/record/' + first.id), /Pending for posting/); assert.match(await get('/record/' + second.id), /Made by Ravi Supervisor · Posted by Asha Office/);
});

test('the office corrects a wrong entry and it is posted, with the correction in its history', async t => {
  const { who, saved, post, get, save, vouchers, store } = await open(t);
  const made = await save({ litres: 100 }); who.as = office;
  const edit = await post('/record/' + made.id + '/edit', {}); assert.equal(edit.code, 200, edit.error);
  const form = JSON.parse((await get('/record/' + made.id + '?edit=1')).match(/id="fir-data">([\s\S]*?)<\/script>/)[1]); assert.deepEqual([form.edit.pending, form.mayPost], [true, true]);
  const fixed = await save({ litres: 90 }, made.id, { rev: saved(made.id).rev, reopen: true });
  assert.equal(fixed.code, 200, fixed.error); const doc = saved(made.id);
  assert.deepEqual([doc.status, doc.data.litres, doc.createdBy, doc.postedBy.by, vouchers()], ['Posted', 90, 'Ravi Supervisor', 'Asha Office', 1]);
  assert.match(store.history(made.id).at(-1).action, /^Posted · Corrected: litres 100 → 90$/);
  // A posted entry a supervisor changes goes back to wait, and its voucher is taken out.
  who.as = supervisor; const again = await save({ litres: 80 }, made.id, { rev: doc.rev, reopen: true });
  assert.deepEqual([again.status, vouchers(), saved(made.id).postedBy], ['Pending posting', 0, undefined]);
  // A waiting entry can be deleted, and gives its litres back.
  const removed = await post('/record/' + made.id + '/delete', { reason: 'Wrong entry' }); assert.equal(removed.code, 200, removed.error);
});

test('without the Edit right an office login’s entries wait too; what the office makes is posted at once', async t => {
  const { who, save } = await open(t); const part = 'All entries › Vehicle fuel issue';
  who.as = office; assert.equal((await save({})).status, 'Posted');
  who.rights = ['All entries', part, part + ' › Create']; assert.equal((await save({ kmr: 1100, shift: 'Evening' })).status, 'Pending posting');
});

test('a scanned card posts the entry already waiting for the same filling; a supervisor cannot post a card', async t => {
  const { who, saved, post, get, save, store, vouchers } = await open(t);
  const waiting = await save({}); const row = extra => ({ location: 'Jayant OC', shift: 'Morning', vehicle: 'V-335', kmr: 1000, storage: 'B13', litres: 100, time: '06:10', group: 'Dumpers', reviewedBy: 'Asha', ...extra });
  who.as = office;
  const card = await post('/fuel-issue/register', { day, sheet: { bowser: 'B13', supervisor: 'M' }, rows: [row(), row({ vehicle: 'T-10', kmr: undefined, hmr: 5, litres: 60 })] });
  assert.deepEqual([card.code, card.matched, card.held], [200, 1, false], card.error); assert.equal(saved(waiting.id).status, 'Posted'); assert.equal(store.fuelIssues().length, 2); assert.equal(vouchers(), 2);
  who.as = supervisor;
  const own = await post('/fuel-issue/register', { day, sheet: { bowser: 'B13', supervisor: 'M' }, rows: [row({ shift: 'Evening', kmr: 1100, litres: 40 })] });
  assert.equal(own.code, 403); assert.match(own.error, /Manual Entry only/); assert.equal(store.pendingFuel().length, 0);
});

test('the office posts and starts a correction in whatever role it is working in', async t => {
  const { who, saved, post, get, save } = await open(t), made = await save({});
  const role = roleKey('Site In-charge'); who.as = { ...office, profile: role, id: 'Jayant-' + role };
  const page = await get('/fuel-issue/pending'); assert.match(page, /data-fp-post/); assert.match(page, /data-fp-edit/); assert.match(page, /action="\/entries\/start\/E11"/);
  assert.equal(JSON.parse(await get('/pending.json')).fuel, 1);
  const done = await post('/fuel-issue/post', { actor: who.as.id, items: [{ id: made.id, rev: saved(made.id).rev }] });
  assert.deepEqual([done.code, done.posted], [200, [made.id]], done.error); assert.equal(saved(made.id).status, 'Posted');
});

test('restored fuel issues are posted again once, with the same date, figures, stock and voucher as before', async t => {
  const { db, store, who, saved, save, vouchers } = await open(t); who.as = office;
  const made = [await save({}), await save({ kmr: 1100, litres: 50, shift: 'Evening' })].map(row => saved(row.id)), stock = () => JSON.stringify(store.stockMovements().map(({ doc, qty, value, date, type }) => [doc, qty, value, date, type]).sort());
  const before = stock(), figures = doc => { const { voucher, ...rest } = doc.result; return rest; };
  for (const doc of made.toReversed()) store.remove(doc.id, office, { admin: true, reason: 'WRONG DATE' });
  for (const row of store.deletedEntries()) if (row.type === 'E11') store.restoreDeleted(row.seq, office);
  assert.equal(vouchers(), 0);
  const plan = { key: 'x', numbers: made.map(doc => doc.number) }, run = () => postRestoredOnce(db, store, plan, () => {}), done = run();
  assert.deepEqual([done.posted, done.failed, done.litres, done.days], [2, 0, 150, { [day]: 2 }]);
  for (const was of made) { const now = saved(was.id); assert.deepEqual([now.status, now.day, now.number, now.data, figures(now)], ['Posted', was.day, was.number, was.data, figures(was)]); }
  assert.equal(stock(), before); assert.equal(vouchers(), 2); assert.deepEqual(run(), done); assert.equal(vouchers(), 2);
});

test('a supervisor needs no stock to send an entry; the office needs it to post', async t => {
  const { db, who, saved, post, get, save, store, vouchers } = await open(t), stock = () => store.stockMovements().reduce((sum, move) => sum + move.qty, 0);
  const a = await save({ litres: 900 }), b = await save({ kmr: 1100, litres: 300, shift: 'Evening' }), c = await save({ kmr: 1200, litres: 5000, shift: 'Evening' });
  for (const made of [a, b, c]) { assert.equal(made.code, 200, made.error); const doc = saved(made.id); assert.deepEqual([doc.status, doc.waits, doc.result.lots, doc.result.rate], ['Pending posting', undefined, undefined, undefined]); }
  assert.equal(stock(), 1000, 'nothing is taken while they wait'); assert.match(await get('/record/' + b.id), /The stock is taken and the voucher is made when the office posts it/);
  who.as = office;
  assert.equal((await save({ kmr: 1300, litres: 1001 })).code, 422, 'the office’s own entry needs its stock at once');
  assert.match(await get('/fuel-issue/pending'), /Not enough stock in B13 \(100 L left\)/);
  const items = () => [a, b].map(({ id }) => ({ id, rev: saved(id).rev })), first = await post('/fuel-issue/post', { items: items() });
  assert.deepEqual(first.posted, [a.id]); assert.match(first.kept[0].reason, /Not enough stock in B13: 300 L is to be issued but 100 L is available/);
  assert.deepEqual([saved(b.id).status, stock(), vouchers()], ['Pending posting', 100, 1]);
  // More diesel comes in: now it posts.
  const grn = JSON.parse(db.prepare("SELECT document FROM entry_review_docs WHERE id='grn'").get().document);
  db.prepare('INSERT INTO entry_review_docs VALUES(?,?)').run('grn2', JSON.stringify({ ...grn, id: 'grn2', number: 'CMLL/GRN/JOC/26-27/00002' }));
  const second = await post('/fuel-issue/post', { items: [{ id: b.id, rev: saved(b.id).rev }] });
  assert.deepEqual([second.posted, stock(), vouchers()], [[b.id], 800, 2]); assert.equal(saved(b.id).result.rate, 95);
});

test('Manual Entry offers remarks; one lets an entry without a reading be saved and is shown to the office', async t => {
  const { who, saved, get, save } = await open(t), form = await get('/new/E11');
  for (const words of ['No meter on this vehicle', 'Meter not working', 'Meter replaced / reset', 'Code to be added to Equipment Master', 'Confirmed with supervisor', 'Other – write remark']) assert.ok(form.includes(words), words);
  const plain = await save({ kmr: undefined }); assert.equal(plain.code, 422); assert.match(plain.error, /Enter the KMR or the HMR/);
  const made = await save({ kmr: undefined, override: 'No meter on this vehicle', flags: 'Enter KMR or HMR' }); assert.equal(made.code, 200, made.error);
  assert.equal(made.entry.rm, 'No meter on this vehicle'); assert.equal(saved(made.id).data.override, 'No meter on this vehicle');
  who.as = office; assert.match(await get('/fuel-issue/pending'), /Accepted: No meter on this vehicle/);
});

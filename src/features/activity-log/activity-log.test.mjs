import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, mkdir, readdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { readFileSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import express from 'express';
import { createEntryStore } from '../entries/entry-store.mjs';
import { createEntriesRouter } from '../entries/routes.mjs';
import { businessDay } from '../entries/entry-rules.mjs';
import { roleKey } from '../entries/review-masters.mjs';
import { createActivityStore } from './activity-store.mjs';
import { registerRequestLog, activityPath } from './request-log.mjs';
import { startNightlyBackup } from './nightly-backup.mjs';
import { entryChanges } from './activity-report.mjs';
import { menuForUrl } from '../application-access/menu-policy.mjs';

const day = businessDay(), profile = roleKey('Site Store'), me = 'Jayant-' + profile;
async function open(t) {
  const db = new DatabaseSync(':memory:'), shared = new DatabaseSync(':memory:'), activity = createActivityStore(shared), store = createEntryStore(db);
  const put = (id, more = {}) => { const doc = { id, type: 'E20', site: 'Jayant', status: 'Posted', number: 'CMLL/ITR/JOC/26-27/0000' + id.slice(-1), day, created: new Date().toISOString(), maker: me, createdBy: 'Asha', rev: 1, data: { place: 'Jayant OC', remarks: 'First', transfers: '[{"to":"T1","litres":40}]' }, result: { litres: 0, lots: [] }, ...more };
    db.prepare('INSERT INTO entry_review_docs VALUES(?,?)').run(id, JSON.stringify(doc)); return doc; };
  const who = { login: 'suyogpatil', admin: true, requestedBy: 'SUYOG PATIL' }, app = express();
  const verifySession = async () => ({ profile: { login: who.login, name: who.requestedBy } });
  shared.exec('CREATE TABLE po_approvers(id INTEGER PRIMARY KEY,name TEXT,phone TEXT,pulse_login TEXT)');
  registerRequestLog(app, { db: shared, activity, verifySession, origin: 'http://diesel.test' });
  app.post('/po-approvers', express.json(), (req, res) => { shared.prepare('INSERT INTO po_approvers(name,phone,pulse_login) VALUES(?,?,?)').run(req.body.name, req.body.phone, 'x'); res.redirect(303, '/ok'); });
  app.get('/ok', (_req, res) => res.send('ok'));
  app.use((req, _res, next) => { req.dieselActor = { site: 'Jayant', profile, id: me, businessDay: day, ...who }; next(); });
  app.use('/entries', createEntriesRouter(db, { activity, backupState: () => ({ last: null, good: { at: '2026-12-31T20:30:00.000Z', bytes: 1048576 } }) }));
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening'); t.after(() => { server.close(); server.closeAllConnections(); db.close(); shared.close(); });
  const url = 'http://127.0.0.1:' + server.address().port;
  const get = async path => { const r = await fetch(url + path); return { status: r.status, text: await r.text() }; };
  const post = async (path, body, headers = {}) => { const r = await fetch(url + path, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) }); return { status: r.status, text: await r.text(), to: r.headers.get('location') }; };
  const rows = () => activity.rows('2000', '3000');
  return { db, shared, store, activity, put, who, url, get, post, rows };
}

test('a deleted entry is kept whole with its reason, its number is not used again, and Restore brings it back as a draft', async t => {
  const { db, store, put, who, get, post, url } = await open(t);
  put('a1'); db.prepare("INSERT INTO entry_review_history(doc,actor,action,stamp,snapshot,person) VALUES('a1',?,'Submit',?,?,'Asha')").run(me, new Date().toISOString(), JSON.stringify(store.entry('a1')));
  db.prepare("INSERT INTO entry_review_files VALUES('f1','a1','slip.pdf','application/pdf',?)").run(Buffer.from('slip'));
  assert.match((await post('/entries/record/a1/delete', { actor: me })).text, /type the reason/); assert.ok(store.entry('a1'));
  assert.equal((await post('/entries/record/a1/delete', { actor: me, reason: 'Entered twice' })).status, 200); assert.equal(store.entry('a1'), undefined);
  const list = await get('/entries/deleted-entries'); for (const words of ['Entered twice', 'SUYOG PATIL', '00001', 'last copy made on']) assert.ok(list.text.includes(words), words);
  const view = await get('/entries/deleted-entries/1'); for (const words of ['First', 'slip.pdf', 'Restore as draft', 'Asha']) assert.ok(view.text.includes(words), words);
  assert.equal((await get('/entries/deleted-entries/1/file/f1')).text, 'slip');
  assert.throws(() => db.exec('DELETE FROM deleted_entries'), /kept/);
  const back = await fetch(url + '/entries/deleted-entries/1/restore', { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'actor=' + me }); assert.equal(back.status, 303);
  const doc = store.entry('a1'); assert.deepEqual([doc.status, doc.number, doc.result, doc.data.remarks, store.history('a1').length], ['Draft', 'CMLL/ITR/JOC/26-27/00001', {}, 'First', 2]);
  assert.ok(store.fileOf('f1')); assert.throws(() => store.restoreDeleted(1, { id: me }), /already restored/);
  assert.equal((await get('/entries/record/a1')).status, 200, 'the draft opens');
  // What Pulse made by itself is not brought back alone.
  put('v2', { type: 'E21', maker: 'Pulse', number: 'CMLL/VCH/JOC/26-27/00002', data: { location: 'Jayant OC' } }); store.remove('v2', { id: me, site: 'Jayant' }, { admin: true, reason: 'test' });
  assert.throws(() => store.restoreDeleted(2, { id: me }), /made by Pulse/);
  who.admin = false; for (const path of ['/entries/deleted-entries', '/entries/deleted-entries/1', '/entries/report/activity-log']) assert.equal((await get(path)).status, 403, path);
  assert.doesNotMatch((await get('/entries/reports')).text, /Activity Log|Deleted Entries/);
});

test('the Activity Log lists each step with its old and new values, the login, deletions, and what is done outside entries', async t => {
  const { db, shared, store, put, get, post, rows } = await open(t);
  put('a1'); const was = store.entry('a1'), step = (doc, action, person) => db.prepare('INSERT INTO entry_review_history(doc,actor,action,stamp,snapshot,person,login) VALUES(?,?,?,?,?,?,?)').run('a1', me, action, new Date().toISOString(), JSON.stringify(doc), person, 'asha');
  step(was, 'Submit', 'Asha'); step({ ...was, rev: 2, data: { ...was.data, remarks: 'Second', transfers: '[{"to":"T1","litres":60}]' } }, 'Submit', 'Ravi');
  await post('/entries/record/a1/delete', { actor: me, reason: 'Entered twice' });
  assert.match((await get('/entries/reports')).text, /Activity Log[\s\S]*Deleted Entries/);
  await get('/entries/report/activity-log'); await get('/entries/stock-statement?site=Jayant');
  assert.equal((await post('/po-approvers', { name: 'Ravi', phone: '9876543210' })).status, 303);
  assert.equal((await post(activityPath, { what: 'Downloaded', title: 'Stock Statement', page: '/entries/stock-statement?from=2026-12-01' }, { Origin: 'http://diesel.test' })).status, 204);
  assert.equal((await post(activityPath, { what: 'Downloaded', title: 'x' }, { Origin: 'http://other.test' })).status, 403);
  await new Promise(resolve => setTimeout(resolve, 30));
  const lines = rows().map(row => [row.person, row.section, row.action, row.detail]);
  for (const line of [['SUYOG PATIL', 'Stock Statement', 'Report opened', 'site: Jayant'], ['SUYOG PATIL', 'PO approvers', 'Added', 'Ravi, x, mobile ending 3210'], ['SUYOG PATIL', 'Stock Statement', 'Downloaded', 'from: 2026-12-01']]) assert.ok(lines.some(row => JSON.stringify(row) === JSON.stringify(line)), JSON.stringify([line, lines]));
  const page = (await get('/entries/report/activity-log?show=1')).text;
  for (const words of ['Remarks First → Second', 'Diesel Qty (L) 40 → 60', 'Reason: Entered twice', '>asha<', 'Report opened', '9876543210'.slice(-4)]) assert.ok(page.includes(words), words);
  assert.doesNotMatch(page, /9876543210/);
  assert.throws(() => shared.exec('DELETE FROM activity_log'), /never changed/); assert.throws(() => shared.exec("UPDATE activity_log SET person='x'"), /never changed/);
  assert.deepEqual([menuForUrl('/entries/deleted-entries'), menuForUrl('/entries/report/activity-log')], ['Reports', 'Reports']);
});

test('a save made in a request keeps the login of the person who made it', async t => {
  const { db, put, post } = await open(t); put('a1');
  await post('/entries/record/a1/delete', { actor: me, reason: 'Entered twice' });
  const url = await post('/entries/deleted-entries/1/restore', { actor: me }); assert.equal(url.status, 403, 'only the page’s own form restores');
  put('b2', { status: 'Draft' });
  await post('/entries/record/b2', { actor: me, type: 'E20', action: 'Save draft', rev: 1, day, data: { place: 'Jayant OC', remarks: 'Kept' } });
  assert.equal(db.prepare("SELECT login FROM entry_review_history WHERE doc='b2' ORDER BY seq DESC LIMIT 1").get()?.login, 'suyogpatil');
});

test('entry changes name the box, and a blank box reads as blank', () => {
  assert.equal(entryChanges({ type: 'E25', day: '2026-12-30', data: { rate: 115 } }, { type: 'E25', day: '2026-12-31', data: { rate: 118, driver: 'Ramesh' } }), 'Date 2026-12-30 → 2026-12-31; Rate (₹/L) 115 → 118; Driver Name blank → Ramesh');
});

test('master saves are logged with old and new values, and the changes kept before the log come in once', async t => {
  const db = new DatabaseSync(':memory:'), activity = createActivityStore(db), folder = await mkdtemp(join(tmpdir(), 'items-')); t.after(async () => { db.close(); await rm(folder, { recursive: true }); });
  const record = { master: 'account-master', code: 'A1', revision: 2, updatedAt: '2026-12-20T05:00:00.000Z', values: { 'A/C Name': 'ANGEL', City: 'Nagpur' }, changes: [{ revision: 1, action: 'created', actorName: 'Asha', at: '2026-12-19T05:00:00.000Z', snapshot: { values: { 'A/C Name': 'ANGEL', City: 'Pune' } } },
    { revision: 2, action: 'edited', actorName: 'Ravi', at: '2026-12-20T05:00:00.000Z', reason: 'Moved', snapshot: { values: { 'A/C Name': 'ANGEL', City: 'Nagpur' } } }] };
  const at = join(folder, 'a'.repeat(64), 'account-master', 'b'.repeat(64)); await mkdir(at, { recursive: true }); await writeFile(join(at, 'record.json'), JSON.stringify(record));
  assert.equal(await activity.importMasters(folder), 2); assert.equal(await activity.importMasters(folder), 0);
  const watched = activity.watchMasters({ update: async () => ({ ...record }), list: () => 'list' }); assert.equal(watched.list(), 'list');
  await watched.update({ id: 'ravi', name: 'Ravi' }, 'account-master');
  assert.deepEqual(activity.rows('2000', '3000').map(row => [row.person, row.login, row.section, row.action, row.number, row.detail]).filter(row => row[1] === 'ravi'), [['Ravi', 'ravi', 'Account Master', 'Edited', 'A1', 'ANGEL · City Pune → Nagpur · Reason: Moved']]);
});

test('the nightly backup copies, checks and keeps the data once a day after 2 am, removes only old copies, and tells of a failure', async t => {
  const db = new DatabaseSync(':memory:'), folder = await mkdtemp(join(tmpdir(), 'backup-')), items = join(folder, 'items'), directory = join(folder, 'out'), told = []; t.after(async () => { db.close(); await rm(folder, { recursive: true }); });
  db.exec("CREATE TABLE kept(word TEXT); INSERT INTO kept VALUES('diesel')"); await mkdir(items); await writeFile(join(items, 'record.json'), '{}');
  let clock = new Date('2026-12-31T19:00:00Z'), broken = false;
  const nightly = startNightlyBackup({ db, directory, now: () => clock, alert: async words => { told.push(words); }, sources: async () => { if (broken) throw Error('no room'); return { databases: [{ name: 'entries', db }], folders: [{ name: 'master-records', path: items }] }; } }); t.after(nightly.stop);
  await nightly.tick(); assert.equal(nightly.state().last, null, '00:30 is too early');
  clock = new Date('2026-12-31T21:00:00Z'); await nightly.tick(); await nightly.tick();
  assert.deepEqual((await readdir(join(directory, 'daily', '2027-01-01'))).sort(), ['entries.sqlite.gz', 'master-records.tar.gz']); assert.deepEqual(await readdir(join(directory, 'monthly')), ['2027-01']);
  assert.equal(db.prepare('SELECT count(*) n FROM backup_runs').get().n, 1); assert.ok(nightly.state().good.bytes > 0);
  const copy = join(folder, 'copy.sqlite'); writeFileSync(copy, gunzipSync(readFileSync(join(directory, 'daily', '2027-01-01', 'entries.sqlite.gz'))));
  const opened = new DatabaseSync(copy); assert.equal(opened.prepare('SELECT word FROM kept').get().word, 'diesel'); opened.close();
  for (let at = 1; at <= 32; at++) await mkdir(join(directory, 'daily', '2026-11-' + String(at).padStart(2, '0')), { recursive: true });
  clock = new Date('2027-01-01T21:00:00Z'); broken = true; await nightly.tick(); await nightly.tick(); assert.equal(told.length, 1); assert.match(told[0], /02-01-2027 did not finish: .*no room/); assert.equal((await readdir(join(directory, 'daily'))).length, 33, 'a failed night removes nothing');
  broken = false; await nightly.tick(); assert.equal((await readdir(join(directory, 'daily'))).length, 30); assert.equal(nightly.state().last.ok, 1);
});

test('a damaged index is made again in the copy and the data kept; the live file is not changed', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'mend-')), file = join(folder, 'live.sqlite'); let db = new DatabaseSync(file); t.after(async () => { db.close(); await rm(folder, { recursive: true }); });
  db.exec("CREATE TABLE people(login TEXT PRIMARY KEY, name TEXT); INSERT INTO people VALUES('a','Asha'),('r','Ravi'); CREATE TABLE sign_in_activity(grant_hash TEXT PRIMARY KEY, at INTEGER); INSERT INTO sign_in_activity VALUES('x',1)");
  const pages = ['people', 'sign_in_activity'].map(name => db.prepare('SELECT rootpage AS n FROM sqlite_schema WHERE name=?').get('sqlite_autoindex_' + name + '_1').n); db.close();
  // Both indexes are left empty while their tables are full, as a cut-off write leaves them.
  const bytes = readFileSync(file); for (const page of pages) bytes.fill(0, (page - 1) * 4096, page * 4096), bytes.set([10, 0, 0, 0, 0, 16, 0, 0], (page - 1) * 4096); writeFileSync(file, bytes);
  db = new DatabaseSync(file); const live = () => db.prepare('PRAGMA quick_check').all().map(row => Object.values(row)[0]).join(); assert.match(live(), /wrong # of entries in index/);
  const nightly = startNightlyBackup({ db: new DatabaseSync(':memory:'), directory: join(folder, 'out'), now: () => new Date('2026-12-31T21:00:00Z'), sources: async () => ({ databases: [{ name: 'live', db }] }) }); t.after(nightly.stop);
  await nightly.tick(); const { last } = nightly.state(); assert.equal(last.ok, 1, last.note); assert.match(last.note, /made again in the copy: live: wrong # of entries/); assert.match(live(), /wrong # of entries/);
  const copy = join(folder, 'copy.sqlite'); writeFileSync(copy, gunzipSync(readFileSync(join(folder, 'out', 'daily', '2027-01-01', 'live.sqlite.gz'))));
  const opened = new DatabaseSync(copy); assert.deepEqual([opened.prepare('PRAGMA quick_check').get().quick_check, opened.prepare("SELECT name FROM people WHERE login='r'").get().name], ['ok', 'Ravi']); opened.close();
});

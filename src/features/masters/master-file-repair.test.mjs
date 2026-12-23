import assert from 'node:assert/strict';
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync, writeSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { openHostedMasterDatabase } from './hosted-master-storage.mjs';
import { createPulseMasterStore } from '../pulse-masters/pulse-master-store.mjs';
import { masterFile, repairedPath, repairMasterFile, repairReport, scheduleMasterRepair } from './master-file-repair.mjs';

const digest = path => createHash('sha256').update(readFileSync(path)).digest('hex');
function made(t) {
  const dir = mkdtempSync(join(tmpdir(), 'diesel-repair-')), path = join(dir, 'masters.sqlite');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const db = openHostedMasterDatabase(path), store = createPulseMasterStore(db);
  const add = db.prepare("INSERT INTO master_records VALUES(?, 'item', ?, ?, ?, '', '', 1, 'Approved', ?, 'maker', '2026-12-01', 1, NULL, NULL)");
  for (let i = 0; i < 400; i++) add.run('id' + i, 'C' + i, 'c' + i, 'Record ' + i, JSON.stringify({ rate: i + 0.5, note: 'x'.repeat(300) }));
  db.prepare('INSERT INTO master_history VALUES(?,1,?,?,?,?,?,?)').run('id1', 'save', 'a', 'A', 'now', '', '{}');
  db.prepare('INSERT INTO master_files VALUES(?,?,?,?,?)').run('f1', 'id1', 'slip', 'slip.pdf', new Uint8Array(20000).fill(7));
  store.add('driver', [{ empId: 'CMPL22477', name: 'ABHAY KUMAR' }], 'Me', 'now');
  store.replace({ driver: Array.from({ length: 3000 }, (_, i) => ({ empId: 'CMPL' + i, name: 'DRIVER ' + i })) }, '2026-12-23T10:19:00Z');
  db.close();
  return path;
}
// Overwrites pages in the middle of a table's own tree, or of its long values.
function damage(path, table, { root = false } = {}) {
  const db = new DatabaseSync(path), size = db.prepare('PRAGMA page_size').get().page_size;
  const page = root ? db.prepare('SELECT rootpage AS p FROM sqlite_master WHERE name=?').get(table).p : db.prepare("SELECT pageno AS p FROM dbstat WHERE name=? AND pagetype='overflow' ORDER BY pageno LIMIT 1 OFFSET 5").get(table)?.p;
  db.close();
  const file = openSync(path, 'r+'); writeSync(file, Buffer.alloc(size, 0xff), 0, size, (page - 1) * size); closeSync(file);
}

test('a damaged Pulse copy: every other record moves to the new file and the damaged file is not touched', t => {
  const path = made(t); damage(path, 'pulse_master_copies', { root: true });
  const before = digest(path), report = repairMasterFile(path);
  assert.equal(report.state, 'repaired'); assert.deepEqual(report.fetchedAgain, ['pulse_master_copies']);
  assert.equal(digest(path), before, 'the damaged file stays as it was');
  assert.equal(masterFile(path), repairedPath(path)); assert.equal(repairReport(path).state, 'repaired');
  const db = openHostedMasterDatabase(masterFile(path)), store = createPulseMasterStore(db);
  assert.equal(db.prepare('SELECT count(*) AS n FROM master_records').get().n, 400);
  assert.equal(JSON.parse(db.prepare("SELECT values_json AS v FROM master_records WHERE id='id7'").get().v).rate, 7.5);
  assert.equal(db.prepare('SELECT bytes FROM master_files').get().bytes.length, 20000);
  assert.equal(store.read('driver').records[0].name, 'ABHAY KUMAR');
  store.replace({ driver: [{ empId: 'CMPL1', name: 'NEW' }] }, 'now'); assert.equal(store.read('driver').records.length, 2, 'the Pulse copy saves again');
  db.close(); assert.equal(repairMasterFile(path).state, 'already repaired');
});

test('damage deep in the long values of the Pulse copy: the lines that can be read are kept', t => {
  const path = made(t); damage(path, 'pulse_master_copies');
  assert.equal(repairMasterFile(path).state, 'repaired');
  const db = new DatabaseSync(masterFile(path)); assert.equal(db.prepare('SELECT count(*) AS n FROM master_records').get().n, 400); db.close();
});

test('a damaged index is built again from the whole table', t => {
  const path = made(t), db = new DatabaseSync(path), name = db.prepare("SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='master_records' LIMIT 1").get().name; db.close();
  damage(path, name, { root: true });
  const report = repairMasterFile(path); assert.equal(report.state, 'repaired'); assert.equal(report.fetchedAgain, undefined);
  const fixed = new DatabaseSync(masterFile(path)); assert.equal(fixed.prepare("SELECT name FROM master_records WHERE id='id399'").get().name, 'Record 399'); fixed.close();
});

test('damage to real records: nothing is changed, and the reason names the table', t => {
  const path = made(t); damage(path, 'master_records', { root: true });
  const before = digest(path);
  assert.throws(() => repairMasterFile(path), /master_records/);
  assert.equal(digest(path), before); assert.equal(masterFile(path), path);
});

test('a sound file is left alone, and the app restarts only after a repair', async t => {
  const path = made(t); assert.equal(repairMasterFile(path).state, 'file is sound'); assert.equal(masterFile(path), path);
  for (const [repair, restarts] of [[() => ({ state: 'repaired' }), 1], [() => { throw new Error('no'); }, 0], [() => ({ state: 'file is sound' }), 0]]) {
    let count = 0, seen; scheduleMasterRepair(path, { after: 1, repair, restart: () => { count++; }, report: outcome => { seen = outcome; } });
    await new Promise(resolve => setTimeout(resolve, 20)); assert.equal(count, restarts); assert.ok(seen.state);
  }
});

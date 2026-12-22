import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { createEntryStore } from './entry-store.mjs';
import { sampleEntrySummary, clearSampleEntries } from './clear-sample-entries.mjs';
import { clearSampleEntriesPage } from './clear-sample-entries-page.mjs';

test('Clear sample entries backs up first, removes every entry with its files and numbers, and leaves masters alone', () => {
  const folder = mkdtempSync(join(tmpdir(), 'diesel-clear-')), file = join(folder, 'site-stock.sqlite');
  const db = new DatabaseSync(file), store = createEntryStore(db);
  db.exec("CREATE TABLE master_records(id TEXT PRIMARY KEY, name TEXT); INSERT INTO master_records VALUES('a1','INVENTORY DIESEL');");
  db.exec("CREATE TABLE IF NOT EXISTS inventory_opening(site TEXT, storage TEXT, snapshot TEXT); INSERT INTO inventory_opening VALUES('Jayant','UG Tank','{}');");
  db.prepare('INSERT INTO entry_review_docs VALUES(?,?)').run('d1', JSON.stringify({ id: 'd1', type: 'E1', site: 'Jayant', status: 'Draft', number: 'CMLL/IND/JOC/26-27/00007', data: {} }));
  db.prepare('INSERT INTO entry_review_docs VALUES(?,?)').run('d2', JSON.stringify({ id: 'd2', type: 'E24', site: 'Jayant', status: 'Posted', data: {} }));
  db.prepare('INSERT INTO entry_review_files VALUES(?,?,?,?,?)').run('f1', 'd2', 'invoice.pdf', 'application/pdf', Buffer.from('%PDF'));
  db.prepare('INSERT INTO entry_review_numbers VALUES(?,?,?,?)').run('JOC', 'E1', '26-27', 7);
  db.prepare('INSERT INTO entry_review_history(doc,actor,action,stamp,snapshot) VALUES(?,?,?,?,?)').run('d1', 'x', 'Submit', '2026-12-01', '{}');
  assert.equal(store.list('Jayant').length, 2);
  const summary = sampleEntrySummary(db);
  assert.deepEqual([summary.entries, summary.files, summary.series], [2, 1, 1]);
  assert.deepEqual(summary.kinds.map(([name]) => name).sort(), ['Diesel indent', 'Manual voucher']);
  assert.throws(() => clearSampleEntries(db, { confirm: 'clear please' }), /^Error: Nothing was cleared: type CLEAR in the box/);
  assert.equal(store.list('Jayant').length, 2, 'without the word nothing goes');
  const done = clearSampleEntries(db, { confirm: 'CLEAR', now: () => '2026-12-22T06:30:00.000Z' });
  assert.ok(existsSync(done.backup) && done.backup.startsWith(join(folder, 'backups')), 'the backup is saved beside the database');
  const copy = new DatabaseSync(done.backup, { readOnly: true });
  assert.equal(copy.prepare('SELECT count(*) AS n FROM entry_review_docs').get().n, 2, 'the backup holds every entry'); copy.close();
  for (const table of ['entry_review_docs', 'entry_review_files', 'entry_review_numbers', 'entry_review_history']) assert.equal(db.prepare(`SELECT count(*) AS n FROM ${table}`).get().n, 0, table + ' is empty');
  assert.equal(db.prepare('SELECT count(*) AS n FROM master_records').get().n, 1, 'masters stay');
  assert.equal(db.prepare('SELECT count(*) AS n FROM inventory_opening').get().n, 1, 'opening stock stays');
  assert.equal(store.list('Jayant').length, 0, 'open pages see the entries gone');
  const html = clearSampleEntriesPage(sampleEntrySummary(db), { done });
  assert.match(html, /2 entries, 1 uploaded files and 1 number series were removed on 22-12-2026 12:00 IST/);
  assert.match(html, /There are no entries to clear\./);
  db.close();
});

test('only a Diesel administrator may open Clear sample entries on the live site', async () => {
  const { readFileSync } = await import('node:fs');
  const routes = readFileSync(new URL('./routes.mjs', import.meta.url), 'utf8');
  assert.match(routes, /const mayClear=req=>req\.dieselActor\?\.admin===true\|\|\(!hosted&&!req\.dieselActor\?\.hosted\);/);
  assert.match(routes, /router\.post\('\/admin\/clear-sample-entries',[^]*?if \(!mayClear\(req\)\) return recordNotice\(res,403,'Nothing was cleared: only a Diesel administrator may clear entries/);
});

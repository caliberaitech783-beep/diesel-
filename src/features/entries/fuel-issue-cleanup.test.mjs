import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { createEntryStore } from './entry-store.mjs';
import { clearFuelIssuesOnce } from './fuel-issue-cleanup.mjs';

test('the fuel issues saved until the cut-off are deleted once, with a backup; everything else stays', () => {
  const folder = mkdtempSync(join(tmpdir(), 'diesel-fuel-')), db = new DatabaseSync(join(folder, 'site-stock.sqlite')), store = createEntryStore(db);
  const put = (id, type, created, status = 'Posted', result = {}) => db.prepare('INSERT INTO entry_review_docs VALUES(?,?)').run(id, JSON.stringify({ id, type, site: id === 'b' ? 'Sasti' : 'Jayant', status, number: status === 'Draft' ? '' : 'CMLL/' + type + '/' + id,
    day: '2026-12-22', created, maker: 'm', rev: 1, data: {}, result }));
  put('a', 'E11', '2026-12-22T10:00:00.000Z', 'Posted', { voucher: { id: 'v' } }); put('b', 'E11', '2026-12-23T05:00:00.000Z'); put('c', 'E11', '2026-12-23T05:10:00.000Z', 'Draft');
  put('later', 'E11', '2026-12-23T06:30:00.000Z'); put('v', 'E21', '2026-12-22T10:00:00.000Z'); put('grn', 'E7', '2026-12-22T09:00:00.000Z');
  db.prepare('INSERT INTO entry_review_moves(doc,site,day,storage,litres) VALUES(?,?,?,?,?)').run('a', 'Jayant', '2026-12-22', 'B13', -100);
  db.prepare('INSERT INTO entry_review_moves(doc,site,day,storage,litres) VALUES(?,?,?,?,?)').run('grn', 'Jayant', '2026-12-22', 'B13', 900);
  const run = () => clearFuelIssuesOnce(db, store, undefined, () => {});
  assert.deepEqual(run(), { deleted: 3, kept: 0 });
  assert.deepEqual(['a', 'b', 'c', 'later', 'grn'].map(id => Boolean(store.entry(id))), [false, false, false, true, true]);
  assert.equal(store.entry('v').status, 'Superseded');
  assert.deepEqual(db.prepare('SELECT doc,litres FROM entry_review_moves').all().map(row => [row.doc, row.litres]), [['grn', 900]]);
  assert.equal(readdirSync(join(folder, 'backups')).length, 1);
  put('old', 'E11', '2026-12-22T10:00:00.000Z');
  assert.deepEqual(run(), { deleted: 3, kept: 0 }); assert.ok(store.entry('old'), 'it never runs a second time');
  db.close();
});

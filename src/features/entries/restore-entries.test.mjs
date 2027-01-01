import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { createEntryStore } from './entry-store.mjs';
import { restoreOnce, sastiRestore } from './restore-entries.mjs';

test('only the listed fuel issues come back, once, as drafts with their numbers', () => {
  assert.equal(sastiRestore.numbers.length, 58); assert.ok(!sastiRestore.numbers.includes('CMLL/VFI/SCO/26-27/03119'));
  const db = new DatabaseSync(':memory:'), store = createEntryStore(db), number = n => 'CMLL/VFI/SCO/26-27/' + n;
  const put = (id, n, more = {}) => db.prepare('INSERT INTO entry_review_docs VALUES(?,?)').run(id, JSON.stringify({ id, type: 'E11', site: 'Sasti', status: 'Posted', number: number(n), day: '2027-01-01', created: '2027-01-01T05:00:00.000Z', maker: 'm', rev: 1, data: { vehicle: id, litres: 50 }, result: {}, ...more }));
  for (const [id, n] of [['a', '03115'], ['b', '03173'], ['c', '03119']]) { put(id, n); store.remove(id, { id: 'm', site: 'Sasti', requestedBy: 'Suyog' }, { admin: true, reason: 'WRONG DATE' }); }
  put('new', '03200', { created: '2027-01-01T07:40:00.000Z', data: { vehicle: 'a', litres: 50 } });
  const plan = { ...sastiRestore, from: '2000-01-01', to: '2999-01-01' }, run = () => restoreOnce(db, store, plan, () => {});
  const done = run(); assert.deepEqual([done.found, done.restored, done.failed, done.enteredAgain], [2, 2, 0, 1]);
  for (const [id, n] of [['a', '03115'], ['b', '03173']]) { const doc = store.entry(id); assert.equal(doc.status, 'Draft'); assert.equal(doc.number, number(n)); assert.equal(doc.data.litres, 50); }
  assert.equal(store.entry('c') ?? null, null); assert.deepEqual(run(), done);
  assert.equal(restoreOnce(db, store, { ...sastiRestore, key: 'other', from: '2000-01-01', to: '2000-01-02' }, () => {}).found, 0); db.close();
});

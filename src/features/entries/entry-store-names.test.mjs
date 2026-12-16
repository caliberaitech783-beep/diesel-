import assert from 'node:assert/strict';
import test from 'node:test';
import { openDieselDatabase } from '../../data/database.mjs';
import { createEntryStore } from './entry-store.mjs';

test('a step saved before names were kept shows its site role, not the role ID', t => {
  const db = openDieselDatabase(':memory:'), store = createEntryStore(db); t.after(() => db.close());
  assert.equal(store.roleName('Sasti-entry-7'), 'CFO · Sasti');
  assert.equal(store.roleName('Pulse'), 'Pulse');
  db.prepare('INSERT INTO entry_review_history(doc,actor,action,stamp,snapshot) VALUES(?,?,?,?,?)').run('d1', 'Sasti-entry-7', 'Approved', '2026-12-15T03:50:00Z', '{}');
  db.prepare('INSERT INTO entry_review_history(doc,actor,action,stamp,snapshot,person) VALUES(?,?,?,?,?,?)').run('d1', 'Sasti-entry-7', 'Approved', '2026-12-16T03:50:00Z', '{}', 'RAHUL PATIL');
  assert.deepEqual(store.history('d1').map(step => step.actor), ['CFO · Sasti', 'RAHUL PATIL']);
});

test('an old step shows the person who saved records under that ID, learned from Created By', t => {
  const db = openDieselDatabase(':memory:'); t.after(() => db.close());
  createEntryStore(db);
  db.prepare('INSERT INTO entry_review_docs VALUES(?,?)').run('a', JSON.stringify({ id: 'a', type: 'E3', maker: 'Sasti-entry-7', createdBy: 'SUYOG SUBHASH PATIL', status: 'Posted' }));
  db.prepare('INSERT INTO entry_review_history(doc,actor,action,stamp,snapshot) VALUES(?,?,?,?,?)').run('b', 'Sasti-entry-7', 'Approved', '2026-12-15T03:50:00Z', '{}');
  const store = createEntryStore(db);
  assert.equal(store.history('b')[0].actor, 'SUYOG SUBHASH PATIL');
  store.rememberName({ id: 'ravi.k', requestedBy: 'RAVI KUMAR' });
  assert.equal(store.knownName('ravi.k'), 'RAVI KUMAR');
});

test('fuel issues posted before Consumption vouchers existed get theirs once at start, dated on the issue', t => {
  const db = openDieselDatabase(':memory:'); t.after(() => db.close());
  createEntryStore(db);
  const issue = { id: 'old-issue', type: 'E11', site: 'Jayant', status: 'Posted', number: 'CMLL/VFI/JOC/26-27/00007', day: '2026-12-10', created: '2026-12-10T05:00:00Z', rev: 1,
    data: { source: 'Manual Entry', location: 'Jayant OC', vehicle: 'V-335', storage: 'B13', litres: 50 }, result: { litres: 50, value: 4750, rate: 95 } };
  db.prepare('INSERT INTO entry_review_docs VALUES(?,?)').run(issue.id, JSON.stringify(issue));
  const store = createEntryStore(db);
  const saved = store.everyEntry ? store.everyEntry().find(row => row.id === 'old-issue') : JSON.parse(db.prepare('SELECT document FROM entry_review_docs WHERE id=?').get('old-issue').document);
  assert.ok(saved.result.voucher?.id, 'the issue now has its voucher');
  const voucher = JSON.parse(db.prepare('SELECT document FROM entry_review_docs WHERE id=?').get(saved.result.voucher.id).document);
  assert.deepEqual([voucher.day, voucher.data.voucherType, voucher.data.autoRef, voucher.result.total], ['2026-12-10', 'Consumption', 'CMLL/VFI/JOC/26-27/00007', 4750]);
  createEntryStore(db);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM entry_review_docs WHERE document LIKE '%\"type\":\"E21\"%'").get().n, 1, 'made only once');
});

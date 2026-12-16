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

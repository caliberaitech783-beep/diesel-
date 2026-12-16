import assert from 'node:assert/strict';
import test from 'node:test';
import { openDieselDatabase } from '../../data/database.mjs';
import { createEntryStore } from './entry-store.mjs';

test('history and approval lines show the person name, not the login ID', t => {
  const db = openDieselDatabase(':memory:'), store = createEntryStore(db); t.after(() => db.close());
  store.rememberName({ id: 'Sasti-entry-7', employee: { name: 'RAHUL PATIL' } });
  store.rememberName({ id: 'nobody' });
  assert.equal(store.nameFor('Sasti-entry-7'), 'RAHUL PATIL');
  assert.equal(store.nameFor('nobody'), 'nobody', 'an account with no known name keeps its ID');
  store.rememberName({ id: 'Sasti-entry-7', requestedBy: 'RAHUL S PATIL' });
  assert.equal(store.nameFor('Sasti-entry-7'), 'RAHUL S PATIL', 'the latest name wins');
});

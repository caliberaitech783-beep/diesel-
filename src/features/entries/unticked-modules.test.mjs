import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import { openDieselDatabase } from '../../data/database.mjs';
import { createEntryStore } from './entry-store.mjs';
import { createEntriesRouter } from './routes.mjs';
import { businessDay } from './entry-rules.mjs';
import { roleKey } from './review-masters.mjs';

test('records of a module not ticked in Pulse are left out of All entries, the search and exports', async t => {
  const db = openDieselDatabase(':memory:'), day = businessDay(); createEntryStore(db);
  for (const [id, type] of [['g', 'E7'], ['p', 'E2']]) db.prepare('INSERT INTO entry_review_docs VALUES(?,?)').run(id, JSON.stringify({ id, type, site: 'Jayant', status: 'Posted', number: 'CMLL/' + type + '/JOC/26-27/00001', day, created: day + 'T01:00:00Z', maker: 'm', rev: 1, data: {}, result: {} }));
  const profile = roleKey('Site Store'), app = express();
  let rights = ['All entries', 'All entries › GRN & Department Inspection'];
  app.use((req, res, next) => { req.dieselActor = { site: 'Jayant', profile, id: 'Jayant-' + profile, businessDay: day }; if (rights) req.dieselRights = rights; next(); });
  app.use('/entries', createEntriesRouter(db, {}));
  const server = app.listen(0); await once(server, 'listening'); t.after(() => { server.close(); db.close(); });
  const get = async path => (await fetch('http://127.0.0.1:' + server.address().port + '/entries' + path)).text();
  const shown = async () => [(await get('')).match(/data-record="/g)?.length, JSON.parse(await get('/search.json?q=CMLL')).length, JSON.parse(await get('/export-columns.json')).count];
  const narrowed = await shown();
  assert.deepEqual(narrowed, [1, 1, 1]);
  assert.doesNotMatch(await get('/search.json?q=CMLL'), /Purchase order/);
  rights = null;
  const full = await shown();
  // The purchase order, the GRN and the delivery schedule Diesel makes for a posted purchase order.
  assert.deepEqual(full, [3, 3, 3]);
  assert.match(await get('/search.json?q=CMLL'), /Purchase order/);
});

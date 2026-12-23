import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import { openDieselDatabase } from '../../data/database.mjs';
import { createEntryStore } from './entry-store.mjs';
import { createEntriesRouter } from './routes.mjs';
import { businessDay } from './entry-rules.mjs';
import { roleKey } from './review-masters.mjs';

test('every page carries the attachment preview, and a file opens wherever its record does', async t => {
  const db = openDieselDatabase(':memory:'), day = businessDay(); createEntryStore(db);
  for (const site of ['Jayant', 'Sasti', 'Elsewhere']) {
    db.prepare('INSERT INTO entry_review_docs VALUES(?,?)').run(site, JSON.stringify({ id: site, type: 'E7', site, status: 'Posted', number: 'CMLL/GRN/X/26-27/00001', day, created: day + 'T01:00:00Z', maker: 'm', rev: 1, data: {}, result: {} }));
    db.prepare('INSERT INTO entry_review_files VALUES(?,?,?,?,?)').run('f-' + site, site, 'slip.pdf', 'application/pdf', Buffer.from('%PDF ' + site));
  }
  const profile = roleKey('Site Store'), app = express();
  app.use((req, res, next) => { req.dieselActor = { site: 'Jayant', profile, id: 'Jayant-' + profile, businessDay: day, entrySites: [{ site: 'Jayant', name: 'Jayant OC' }, { site: 'Sasti', name: 'Sasti OC' }] }; next(); });
  app.use('/entries', createEntriesRouter(db, {}));
  const server = app.listen(0); await once(server, 'listening'); t.after(() => { server.close(); db.close(); });
  const get = path => fetch('http://127.0.0.1:' + server.address().port + '/entries' + path);
  assert.match(await (await get('/new/E7')).text(), /\/theme\/assets\/attachment-preview\.js/);
  assert.equal(await (await get('/file/f-Jayant')).text(), '%PDF Jayant');
  assert.equal(await (await get('/file/f-Sasti')).text(), '%PDF Sasti');
  assert.equal((await get('/file/f-Elsewhere')).status, 404);
  assert.equal((await get('/file/none')).status, 404);
});

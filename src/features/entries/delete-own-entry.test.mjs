import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import { openDieselDatabase } from '../../data/database.mjs';
import { createEntryStore } from './entry-store.mjs';
import { createEntriesRouter } from './routes.mjs';
import { businessDay } from './entry-rules.mjs';
import { roleKey } from './review-masters.mjs';

test('an Internal Transfer is deleted by its maker from another role, and by an administrator; nobody else', async t => {
  const db = openDieselDatabase(':memory:'), day = businessDay(); createEntryStore(db);
  const put = id => db.prepare('INSERT INTO entry_review_docs VALUES(?,?)').run(id, JSON.stringify({ id, type: 'E20', site: 'Jayant', status: 'Posted', number: 'CMLL/IT/JOC/26-27/00002', day, created: '2026-12-22T12:20:00.000Z',
    maker: 'Jayant-' + roleKey('Site Store'), makerLogin: 'praful', createdBy: 'PRAFUL', rev: 1, data: { transfers: '[]' }, result: { litres: 0, lots: [] } }));
  let who = {};
  const app = express(); app.use((req, res, next) => { const profile = roleKey('Site In-charge'); req.dieselActor = { site: 'Jayant', profile, id: 'Jayant-' + profile, businessDay: day, ...who }; next(); });
  app.use('/entries', createEntriesRouter(db, {}));
  const server = app.listen(0); await once(server, 'listening'); t.after(() => { server.close(); db.close(); });
  const url = 'http://127.0.0.1:' + server.address().port + '/entries/record/';
  const remove = async id => { const r = await fetch(url + id + '/delete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ actor: 'Jayant-' + roleKey('Site In-charge'), reason: 'Made twice' }) }); return { status: r.status, ...await r.json() }; };
  const page = async id => (await fetch(url + id)).text();
  put('a'); who = { login: 'someoneelse' };
  assert.match(await page('a'), /data-record-delete disabled/);
  assert.match((await remove('a')).error, /only the person who made it, or a Diesel administrator/);
  who = { login: 'praful' };
  const own = await page('a');
  assert.match(own, /data-record-delete>/); assert.match(own, /data-record-edit disabled/);
  assert.equal((await remove('a')).status, 200);
  put('b'); who = { login: 'suyogpatil', admin: true };
  assert.match(await page('b'), /data-record-edit>[^]*data-record-delete>/);
  assert.equal((await remove('b')).status, 200);
  assert.equal(db.prepare("SELECT count(*) n FROM entry_review_docs").get().n, 0);
});

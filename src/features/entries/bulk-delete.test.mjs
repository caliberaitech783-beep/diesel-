import assert from 'node:assert/strict';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import express from 'express';
import { openDieselDatabase } from '../../data/database.mjs';
import { createEntryStore } from './entry-store.mjs';
import { createEntriesRouter } from './routes.mjs';
import { businessDay } from './entry-rules.mjs';
import { roleKey } from './review-masters.mjs';

const day = businessDay(), base = { site: 'Jayant', profile: roleKey('Bowser operator'), id: 'Jayant-' + roleKey('Bowser operator'), businessDay: day };

test('Suyog and Praful delete several ticked records together; others cannot; a record in use stays with the reason', async t => {
  const folder = mkdtempSync(join(tmpdir(), 'diesel-bulk-')), db = openDieselDatabase(join(folder, 'site-stock.sqlite')), store = createEntryStore(db);
  db.exec("CREATE TABLE master_keep(name TEXT); INSERT INTO master_keep VALUES('INVENTORY DIESEL')");
  const put = (id, type, n, data = {}, result = {}, site = 'Jayant') => db.prepare('INSERT INTO entry_review_docs VALUES(?,?)').run(id, JSON.stringify({ id, type, site, status: 'Posted', number: `CMLL/${type}/JOC/26-27/0000${n}`, day,
    created: '2026-12-20T10:00:0' + n + '.000Z', maker: 'someone', createdBy: 'Someone', rev: 1, data, result }));
  const move = db.prepare("SELECT name FROM pragma_table_info('entry_review_moves')").all().map(row => row.name);
  for (const n of [1, 2, 3]) {
    put('f' + n, 'E11', n, { litres: 100 }, { voucher: { id: 'v' + n } });
    put('v' + n, 'E21', n, { auto: true });
    db.prepare(`INSERT INTO entry_review_moves(${move.join(',')}) VALUES(${move.map(() => '?').join(',')})`).run(...move.map(name => ({ doc: 'f' + n, site: 'Jayant', storage: 'B13', litres: -100, day })[name] ?? null));
  }
  put('po', 'E2', 5); put('sch', 'E4', 6, { po: 'po' }); put('po2', 'E2', 7); put('sch2', 'E4', 8, { po: 'po2' }); put('far', 'E11', 9, {}, {}, 'Nowhere');
  let login = 'someoneelse', rights;
  const app = express(); app.use((req, res, next) => { req.dieselActor = { ...base, login }; if (rights) req.dieselRights = rights; next(); }); app.use('/entries', createEntriesRouter(db, {}));
  const server = app.listen(0); await once(server, 'listening'); t.after(() => { server.close(); db.close(); });
  const url = 'http://127.0.0.1:' + server.address().port + '/entries';
  const remove = async (ids, actor = base.id) => { const r = await fetch(url + '/bulk-delete', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: new URL(url).origin }, body: JSON.stringify({ actor, ids, reason: 'Test entries' }) }); return { status: r.status, ...await r.json() }; };
  const count = () => db.prepare('SELECT count(*) AS n FROM entry_review_docs').get().n, before = count();

  assert.match((await remove(['f1'])).error, /only Suyog Patil and Praful Gunde/);
  assert.doesNotMatch(await (await fetch(url + '/type/E11')).text(), /data-bulk-delete/);
  assert.equal(count(), before);
  for (login of ['suyogpatil', 'praful', 'prafulgunde']) assert.match(await (await fetch(url + '/type/E11')).text(), /data-bulk-delete/, login);
  assert.match((await remove([])).error, /no record was ticked/);
  assert.match((await remove(['f1'], 'other')).error, /another site or role/);

  const fuel = await remove(['f1', 'f2', 'f3']);
  assert.deepEqual([fuel.status, fuel.deleted, fuel.kept], [200, 3, []]);
  assert.equal(store.entry('f1'), undefined);
  assert.equal(db.prepare('SELECT count(*) AS n FROM entry_review_moves').get().n, 0, 'the stock goes back');
  assert.equal(store.entry('v2').status, 'Superseded', 'its Consumption voucher leaves the ledger');
  assert.equal(readdirSync(join(folder, 'backups')).filter(name => name.includes('before-bulk-delete')).length, 1);
  assert.ok(existsSync(join(folder, 'backups')));

  const chain = await remove(['po', 'sch', 'po2', 'gone', 'far']);
  assert.equal(chain.deleted, 2, 'a purchase order goes once its schedule, also ticked, is gone');
  assert.deepEqual(chain.kept.map(item => item.id).sort(), ['far', 'gone', 'po2']);
  assert.match(chain.kept.find(item => item.id === 'po2').why, /was made from it. Delete that later entry first/);
  assert.match(chain.kept.find(item => item.id === 'far').why, /filed under Nowhere/);

  rights = ['All entries', 'All entries › Delivery / Diversion Schedule', 'All entries › Delivery / Diversion Schedule › Edit'];
  assert.match((await remove(['sch2'])).kept[0].why, /do not have the right to delete/);
  assert.equal(db.prepare('SELECT count(*) AS n FROM master_keep').get().n, 1, 'masters stay');
});

import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import { openDieselDatabase } from '../../data/database.mjs';
import { createEntryStore } from '../entries/entry-store.mjs';
import { createEntriesRouter } from '../entries/routes.mjs';
import { roleKey } from '../entries/review-masters.mjs';

const day = '2026-12-29', role = roleKey('Bowser operator');
test('a report viewer sees every site; a deleted payment advice stays on record for administrators and viewers', async t => {
  const db = openDieselDatabase(':memory:'), store = createEntryStore(db);
  const put = doc => db.prepare('INSERT INTO entry_review_docs VALUES(?,?)').run(doc.id, JSON.stringify({ rev: 1, day, date: day, status: 'Posted', created: day + 'T05:00:00.000Z', createdBy: 'NARESH', maker: 'x', ...doc }));
  for (const [id, site, vehicle] of [['j', 'Jayant', 'JAY-1'], ['s', 'Sasti', 'SAS-1']]) put({ id, type: 'E11', site, number: 'CMLL/E11/X/26-27/0000' + (id === 'j' ? 1 : 2), data: { source: 'Manual Entry', vehicle, litres: 100, shift: 'Morning', hmr: 5, location: site + ' OC', storage: 'B1' }, result: { litres: 100, lots: [] } });
  put({ id: 'a1', type: 'E3', site: 'Jayant', status: 'Awaiting Treasury', number: 'CMLL/E3/JOC/26-27/00007', data: { party: 'ABC Fuels', location: 'CMPL Nagpur' }, result: { supplier: 'ABC Fuels', amount: 1234 } });
  let who = { login: 'someone' };
  const app = express(); app.use((req, res, next) => { req.dieselActor = { site: 'Jayant', profile: role, id: 'Jayant-' + role, businessDay: day, entrySites: [{ site: 'Jayant', name: 'Jayant OC' }], ...who }; next(); });
  app.use('/entries', createEntriesRouter(db, {}));
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening'); t.after(() => { server.close(); db.close(); });
  const text = async path => { const r = await fetch('http://127.0.0.1:' + server.address().port + '/entries' + path); assert.equal(r.status, 200, path); return r.text(); };
  const register = '/report/issue-register?show=1&from=' + day + '&to=' + day;
  let page = await text(register); assert.match(page, /JAY-1/); assert.doesNotMatch(page, /SAS-1/);
  for (who of [{ login: 'siddharthhoonka' }, { login: 'akshaydixit' }]) { page = await text(register); assert.match(page, /JAY-1/); assert.match(page, /SAS-1/); await text('/account-ledger'); }

  store.remove('a1', { site: 'Jayant', id: 'Jayant-' + role, login: 'praful', requestedBy: 'PRAFUL GUNDE' }, { admin: true });
  assert.equal(store.entry('a1'), undefined);
  assert.deepEqual(store.deletedAdvices().map(row => [row.login, row.deletedBy, row.doc.result.amount]), [['praful', 'PRAFUL GUNDE', 1234]]);
  who = { login: 'akshaydixit' }; page = await text('/payment-advice-report'); assert.match(page, /Deleted payment advices · 1/); assert.match(page, /ABC Fuels[\s\S]*1,234\.00[\s\S]*PRAFUL GUNDE/);
  who = { login: 'someone' }; assert.doesNotMatch(await text('/payment-advice-report'), /Deleted payment advices/);
});

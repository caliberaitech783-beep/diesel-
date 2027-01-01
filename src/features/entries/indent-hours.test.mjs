import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import express from 'express';
import { openDieselDatabase } from '../../data/database.mjs';
import { createEntriesRouter } from './routes.mjs';
import { roleKey, review } from './review-masters.mjs';
import { businessDay } from './entry-rules.mjs';
import { indentClosed, sitePerson, waitingIndents } from './indent-hours.mjs';

const at = time => new Date('2027-01-01T' + time + ':00+05:30');
const site = { login: 'RAVI', person: { name: 'Ravi', site: 'Sasti OC', sites: ['Sasti OC'] } };

test('site people make indents from 6:00 AM to 2:00 PM; the office and administrators at any time', () => {
  for (const [time, open] of [['05:59', false], ['06:00', true], ['13:59', true], ['14:00', false], ['23:30', false], ['00:10', false]]) assert.equal(indentClosed(site, at(time)) === '', open, time);
  for (const actor of [{ ...site, admin: true }, { person: { site: 'Head Office Nagpur', sites: ['Sasti OC'] } }, { person: { site: 'CMPL Nagpur' } }, { person: { site: '', sites: ['Sasti OC', 'Majri OC'] } }, {}]) { assert.equal(sitePerson(actor), false); assert.equal(indentClosed(actor, at('20:00')), ''); }
  for (const name of ['Jayant OC', 'Gauri Pauni OC (2nd)', 'Dudhichua East OC', 'Majri']) assert.equal(sitePerson({ person: { site: name } }), true, name);
});

test('an indent sent 30 minutes ago and not decided is put before its maker only', () => {
  const asked = { a: '2027-01-01T04:30:00.000Z', b: '2027-01-01T04:45:00.000Z', c: '', d: '2027-01-01T04:00:00.000Z', e: '2027-01-01T04:00:00.000Z' };
  const docs = Object.keys(asked).map(id => ({ id, type: 'E1', number: 'CMLL/IND/SCO/26-27/' + id, makerLogin: id === 'd' ? 'other' : 'ravi', ...(id === 'e' ? { closed: {} } : {}) }));
  assert.deepEqual(waitingIndents(docs, site, { askedAt: id => asked[id] }, new Date('2027-01-01T05:00:00.000Z')).map(row => row.id), ['a']);
  assert.deepEqual(waitingIndents(docs, {}, { askedAt: id => asked[id] }), []);
});

test('the lock is kept by Diesel itself, and the reminder comes with the bell', async t => {
  const db = openDieselDatabase(':memory:'), app = express(); let time = at('14:00');
  const person = { ...site, site: 'Sasti', profile: roleKey('Site In-charge'), id: 'Sasti-' + roleKey('Site In-charge'), person: site.person };
  const indentApproval = { requested() {}, decision: () => null, waiting: () => null, mayDecide: () => false, askedAt: () => at('08:00').toISOString(), people: () => [{ name: 'Naresh Pittalwar' }] };
  app.use((req, _res, next) => { req.dieselActor = { ...person }; next(); }); app.use('/entries', createEntriesRouter(db, { indentApproval, clock: () => time }));
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening'); t.after(async () => { await new Promise(done => server.close(done)); db.close(); });
  const base = 'http://127.0.0.1:' + server.address().port + '/entries', id = randomUUID();
  const save = action => fetch(base + '/record/' + id, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ actor: person.id, type: 'E1', action, site: 'Sasti', day: businessDay(), rev: 0, data: { litres: 500, requiredBy: 2, reason: review.reasons[0] } }) });
  for (const action of ['Save indent', 'Save draft']) { const refused = await save(action); assert.equal(refused.status, 422); assert.match((await refused.json()).error, /Indent is closed now\. It can be made from 6:00 AM to 2:00 PM/); }
  assert.match(await (await fetch(base + '/new/E1')).text(), /class="indent-closed" role="alert">Indent is closed now/);
  time = at('09:00'); assert.doesNotMatch(await (await fetch(base + '/new/E1')).text(), /Indent is closed now/);
  const saved = await save('Save indent'); assert.equal(saved.status, 200, await saved.clone().text());
  const bell = await (await fetch(base + '/pending.json')).json(); assert.deepEqual([bell.indents.map(row => row.id), bell.indentApprovers], [[id], 'Naresh Pittalwar']);
});

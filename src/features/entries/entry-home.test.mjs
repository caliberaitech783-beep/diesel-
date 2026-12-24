import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import express from 'express';
import { DatabaseSync } from 'node:sqlite';
import { createEntryStore } from './entry-store.mjs';
import { createEntriesRouter } from './routes.mjs';
import { refileOnce, homeSite, homedTypes, filedByWriter } from './entry-home.mjs';
import { homeOf } from './hosted-review.mjs';
import { fuelStorages } from './fuel-issue-masters.mjs';
import { businessDay } from './entry-rules.mjs';
import { review, roleKey } from './review-masters.mjs';
import { categories } from './workspace-map.mjs';

const day = businessDay(), bowserRole = roleKey('Bowser operator'), storeRole = roleKey('Site Store');
const file = [{ name: 'a.pdf', base64: Buffer.from('%PDF-1.4\n%%EOF').toString('base64') }];

test('a fuel issue saved while working at Jayant is filed and numbered under the location on its form', async t => {
  const db = new DatabaseSync(':memory:'), store = createEntryStore(db), tank = fuelStorages('Sasti OC')[0].code;
  const who = (site, profile) => ({ site, profile, id: site + '-' + profile, businessDay: day, login: 'operator', requestedBy: 'OPERATOR' });
  let actor = who('Jayant', bowserRole), chosen;
  const app = express(); app.use((req, res, next) => { req.dieselActor = { ...actor }; req.activateEntryContext = next => { chosen = next; return true; }; next(); });
  app.use('/entries', createEntriesRouter(db, { readFleet: async () => ({ equipment: [{ door: 'VPC39', category: 'Loader', currentLocation: 'Sasti OC' }], drivers: [] }) }));
  const server = app.listen(0); await once(server, 'listening'); t.after(() => { server.close(); db.close(); });
  const post = async (path, body) => { const r = await fetch('http://127.0.0.1:' + server.address().port + '/entries' + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ actor: actor.id, ...body }) }); return { status: r.status, ...await r.json() }; };

  // Diesel put into the Sasti storage by a Stock Journal, also saved while working at Jayant.
  const journal = store.write(randomUUID(), who('Jayant', storeRole), { type: 'E22', action: 'Submit', rev: 0, day, data: { location: 'Sasti OC', adjustment: 'Increase', item: 'DIESEL (HSD BS VI)', litres: 1000, rate: 100, remarks: 'x', allocations: JSON.stringify([{ storage: tank, litres: 1000 }]), attachments: file } });
  assert.equal(journal.site, 'Sasti');

  const id = randomUUID(), data = { source: 'Manual Entry', documentType: 'CONSUMPTION', location: 'Sasti OC', shift: 'Morning', vehicle: 'VPC39', storage: tank, litres: 380, time: '10:00', hmr: 100 };
  const saved = await post('/record/' + id, { type: 'E11', action: 'Submit', rev: 0, day, data });
  assert.equal(saved.status, 'Posted', saved.error);
  assert.match(saved.number, /\/SCO\//); assert.equal(store.entry(id).site, 'Sasti');

  // Edited from Jayant: it opens at Sasti for the same person, and saves again with its number.
  assert.equal((await post('/record/' + id + '/edit', {})).error, undefined);
  assert.deepEqual(chosen, { site: 'Sasti', role: bowserRole });
  assert.equal(store.entry(id).status, 'Posted', 'Edit alone changes nothing');
  actor = who('Sasti', bowserRole);
  const again = await post('/record/' + id, { type: 'E11', action: 'Submit', reopen: true, rev: store.entry(id).rev, day, data: { ...data, litres: 300 } });
  assert.equal(again.status, 'Posted', again.error); assert.equal(again.number, saved.number); assert.equal(store.entry(id).data.litres, 300);
});

test('entries posted earlier are moved once to the site on their form, keeping their numbers; a backup comes first', () => {
  const folder = mkdtempSync(join(tmpdir(), 'diesel-home-')), db = new DatabaseSync(join(folder, 't.sqlite')), store = createEntryStore(db);
  const put = (id, type, status, data) => db.prepare('INSERT INTO entry_review_docs VALUES(?,?)').run(id, JSON.stringify({ id, type, site: 'Jayant', status, number: 'N/' + id, day, created: day, maker: 'm', rev: 1, data, result: {} }));
  put('a', 'E11', 'Posted', { location: 'Sasti OC' }); put('b', 'E11', 'Posted', { location: 'Jayant OC' }); put('c', 'E11', 'Draft', { location: 'Sasti OC' });
  put('d', 'E20', 'Posted', { place: 'Majri OC' }); put('e', 'E7', 'Posted', { location: 'Sasti OC', receivingSite: 'Sasti OC' }); put('f', 'E11', 'Posted', { location: 'Unknown pit' });
  put('g', 'E19', 'Requested', { fromSite: 'Sasti OC', toSite: 'Majri OC' });
  assert.equal(refileOnce(db, () => {}), 3);
  assert.equal(store.entry('g').site, 'Sasti');
  assert.deepEqual(['a', 'b', 'c', 'd', 'e', 'f'].map(id => store.entry(id).site), ['Sasti', 'Jayant', 'Jayant', 'Majri OC', 'Jayant', 'Jayant']);
  assert.equal(store.entry('a').number, 'N/a');
  assert.equal(readdirSync(join(folder, 'backups')).length, 1);
  assert.equal(refileOnce(db, () => {}), null, 'only once');
  assert.equal(homeSite({ type: 'E11', site: 'Jayant', data: {} }), 'Jayant');
  db.close();
});

test('until a site is picked a person works in their own Pulse site', () => {
  const directory = [{ site: 'Jayant', name: 'Jayant OC' }, { site: 'Sasti', name: 'Sasti OC' }];
  assert.equal(homeOf({ employeeSite: 'SASTI OC' }, directory), 'Sasti');
  assert.equal(homeOf({ employeeSite: '', pulseSites: ['Head Office', 'Sasti OC'] }, directory), 'Sasti');
  assert.equal(homeOf({}, directory), 'Jayant');
});

test('every entry on offer has a rule for the site it is filed under', () => {
  const offered = categories.flatMap(group => group.types);
  assert.ok(offered.length >= 15);
  assert.deepEqual(offered.filter(type => !homedTypes.includes(type) && !filedByWriter.includes(type)), [], 'give a new entry type its site in entry-home.mjs or routes.mjs');
});

test('a GRN saved while working at Jayant goes under the site of its Sasti purchase order', async t => {
  const db = new DatabaseSync(':memory:'), store = createEntryStore(db), actor = { site: 'Jayant', profile: storeRole, id: 'Jayant-' + storeRole, businessDay: day, login: 'operator', requestedBy: 'OPERATOR' };
  db.prepare('INSERT INTO entry_review_docs VALUES(?,?)').run('po', JSON.stringify({ id: 'po', type: 'E2', site: 'Sasti', status: 'Posted', number: 'CMLL/POD/SCO/26-27/00001', day, created: day + 'T01:00:00Z', maker: 'm', rev: 1,
    data: { supplier: 'SANDEEP GASOLENES', basis: 'Delivered', litres: 10000, kl: 10, rateAfter: 90 }, result: { litres: 10000, rate: 90000, value: 900000, supplier: 'SANDEEP GASOLENES' } }));
  let chosen; const app = express(); app.use((req, res, next) => { req.dieselActor = { ...actor }; req.activateEntryContext = next => { chosen = next; return true; }; next(); });
  app.use('/entries', createEntriesRouter(db, {}));
  const server = app.listen(0); await once(server, 'listening'); t.after(() => { server.close(); db.close(); });
  const id = randomUUID(), tank = fuelStorages('Sasti OC')[0].code;
  const answer = await (await fetch('http://127.0.0.1:' + server.address().port + '/entries/record/' + id, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ actor: actor.id, type: 'E7', action: 'Submit', rev: 0, day,
    data: { docType: 'Purchase', receivingSite: 'Sasti OC', supplier: 'SANDEEP GASOLENES', po: 'po', transporter: 'SANDEEP GASOLENES', vehicleNo: 'MH34BZ4428', freightType: 'FOR', refDocNo: 'INV-9', refDocDate: day, receiveDate: day, unloadingSlip: file,
      materials: JSON.stringify([{ material: review.item, invoiceQty: 500, receivedQty: 500, rate: 90 }]), storage: JSON.stringify([{ storage: tank, litres: 500 }]) } }) })).json();
  assert.equal(answer.error, undefined);
  assert.equal(store.entry(id).site, 'Sasti'); assert.match(answer.number, /\/SCO\//);
  assert.deepEqual(chosen, { site: 'Sasti', role: storeRole });
});

test('the fuel issue form can read the stock of its storages again without reloading', async t => {
  const db = new DatabaseSync(':memory:'), app = express();
  createEntryStore(db);
  app.use((req, res, next) => { req.dieselActor = { id: 'op', site: 'Sasti', profile: bowserRole, hosted: true }; next(); });
  app.use('/entries', createEntriesRouter(db, {}));
  const server = app.listen(0); await once(server, 'listening'); t.after(() => { server.close(); db.close(); });
  const read = () => fetch('http://127.0.0.1:' + server.address().port + '/entries/fuel-issue/stock.json');
  const reply = await read(); assert.equal(reply.status, 200); assert.equal(reply.headers.get('cache-control'), 'no-store');
  const { storages } = await reply.json();
  assert.ok(Object.values(storages).flat().some(row => row.code === fuelStorages('Sasti OC')[0].code && row.stock === 0 && Array.isArray(row.lots)));
});

import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import { openDieselDatabase } from '../../data/database.mjs';
import { createEntryStore } from '../entries/entry-store.mjs';
import { createEntriesRouter } from '../entries/routes.mjs';
import { roleKey } from '../entries/review-masters.mjs';
import { statementStorages } from '../entries/stock-statement.mjs';
import { multiSelect, narrowBy, picked } from './report-choices.mjs';
import { dieselReportPage } from './report-page.mjs';
import { reportById } from './report-catalog.mjs';
import { reportSource } from './report-sources.mjs';

const today = '2026-12-31', options = (html, name) => Object.fromEntries([...html.match(new RegExp('<select name="' + name + '"[\\s\\S]*?</select>'))[0].matchAll(/<option value="([^"]*)"(?: selected)?(?: data-at="([^"]*)")?/g)].map(([, value, at]) => [value, at]));

test('each choice carries the sites it belongs to, and the box names the site box it follows', () => {
  const html = multiSelect('party', ['A', 'B'], [], { narrow: narrowBy('site', [{ party: 'A', site: 'Sasti OC' }, { party: 'A', site: 'Majri OC' }, { party: 'B', site: 'Majri OC' }], 'party', 'site') });
  assert.match(html, /data-narrow-by="site"/); assert.deepEqual(options(html, 'party'), { A: 'Sasti OC|Majri OC', B: 'Majri OC' });
});

test('the bowser boxes of the reports hold every bowser of the Storage Location Master with its site', () => {
  const source = reportSource({ docs: [], today }), sasti = statementStorages().find(row => row.loc === 'Sasti OC'), majri = statementStorages().find(row => row.loc === 'Majri OC');
  for (const [id, name] of [['issue-register', row => row.code], ['storage-stock', row => row.code + (row.name ? ' - ' + row.name : '')]]) {
    const html = dieselReportPage({ site: 'Jayant' }, reportById(id), source, {}), stores = options(html, 'storage');
    for (const row of [sasti, majri]) assert.ok(stores[name(row)].split('|').includes(row.loc), id + ' ' + name(row));
    assert.ok('Sasti OC' in options(html, 'site')); assert.doesNotMatch(html.match(/<select name="site"[^>]*>/)[0], /narrow/);
  }
  const transfer = dieselReportPage({ site: 'Jayant' }, reportById('transfer-reconciliation'), source, {});
  for (const name of ['fromPlace', 'toPlace']) assert.match(transfer, new RegExp('name="' + name + '"[^>]*data-narrow-by="site" data-waits="Select site first"'));
});

test('a bowser box waits for its site, other boxes do not, and every site ticked comes back ticked', () => {
  const source = reportSource({ docs: [], today }), html = dieselReportPage({ site: 'Jayant' }, reportById('issue-register'), source, { site: 'All' });
  assert.match(html, /name="storage"[^>]*data-waits="Select site first"/); assert.doesNotMatch(html, /name="(vehicle|driver|shift)"[^>]*data-waits/);
  const site = html.match(/<select name="site"[\s\S]*?<\/select>/)[0]; assert.match(site, /data-all="All"/); assert.doesNotMatch(site, /<option value="[^"]*">/, 'every site is ticked');
  assert.ok(picked('All', 'Majri OC')); assert.ok(picked(['Majri OC'], ['Sasti OC', 'Majri OC'])); assert.ok(!picked(['Majri OC'], ['Sasti OC'])); assert.ok(!picked(['Majri OC'], 'Sasti OC'));
});

test('a person held to one site reads only it in the Stock Statement, the Stock Movement Dump and the Payment Advice Report', async t => {
  const db = openDieselDatabase(':memory:'), store = createEntryStore(db), put = doc => db.prepare('INSERT INTO entry_review_docs VALUES(?,?)').run(doc.id, JSON.stringify({ rev: 1, day: today, status: 'Posted', created: today + 'T05:00:00Z', ...doc }));
  const at = loc => statementStorages().find(row => row.loc === loc).code;
  for (const [id, loc] of [['1', 'Sasti OC'], ['2', 'Majri OC']]) {
    put({ id: 'g' + id, type: 'E7', site: loc === 'Sasti OC' ? 'Sasti' : loc, number: 'CMLL/GRN/X' + id + '/26-27/00001', data: { receivingSite: loc, storage: [{ storage: at(loc), litres: 100 }] }, result: { landedRate: 90 } });
    put({ id: 'p' + id, type: 'E3', site: loc === 'Sasti OC' ? 'Sasti' : loc, number: 'CMLL/PAY/X' + id + '/26-27/00001', data: { party: 'PARTY ' + loc, amount: 10 }, result: { amount: 10 } });
  }
  const who = {}, profile = roleKey('Site Store'), app = express(); app.use((req, _res, next) => { req.dieselActor = { site: 'Majri OC', profile, id: 'Majri OC-' + profile, businessDay: today, ...who }; next(); }); app.use('/entries', createEntriesRouter(db, { treasuryPeople: true }));
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening'); t.after(() => { server.close(); server.closeAllConnections(); db.close(); });
  const read = async path => (await fetch('http://127.0.0.1:' + server.address().port + '/entries/' + path)).text();
  const pages = async () => Promise.all([read('stock-statement'), read('stock-movement-dump?show=1'), read('payment-advice-report?show=1')]);
  for (const html of await pages()) { assert.match(html, /Sasti OC|PARTY Sasti/); assert.match(html, /Majri OC/); }
  Object.assign(who, { siteLock: ['Majri OC'], entrySites: [{ site: 'Majri OC', name: 'Majri OC' }], login: 'akhileshsingh' });
  const [statement, dump, advices] = await pages();
  assert.deepEqual([...new Set(JSON.parse(statement.match(/id="ss-data">([\s\S]*?)<\/script>/)[1]).storages.map(row => row.loc))], ['Majri OC']);
  assert.doesNotMatch(statement, /Sasti OC/); assert.match(dump, /GRN\/MOB/); assert.doesNotMatch(dump, /GRN\/SOC|Sasti OC/); assert.match(advices, /PARTY Majri/); assert.doesNotMatch(advices, /PARTY Sasti/);
  // An administrator, and the Treasury people for payment advices, keep every site.
  who.admin = true; assert.match((await pages())[1], /<td>Sasti OC/); who.admin = false; who.login = 'surajmoon'; assert.match((await pages())[2], /PARTY Sasti/);
});

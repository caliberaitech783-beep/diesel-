import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createApp } from '../../server.mjs';
import { openHostedMasterDatabase } from '../masters/hosted-master-storage.mjs';
import { createPulseMasterStore } from '../pulse-masters/pulse-master-store.mjs';
import { fuelOfficeSite, isSupervisor, siteLock } from './site-lock.mjs';
import { entrySites } from './entry-sites.mjs';
import { roleKey } from './review-masters.mjs';

const only = ['Workspace', 'All entries', 'All entries › Vehicle fuel issue', 'All entries › Vehicle fuel issue › Create'];
const supervisor = sites => ({ dieselAccess: true, dieselDesktopAccess: only, dieselMobileAccess: only, pulseSites: sites });
const names = lock => lock && lock.map(row => row.name);

test('who is held to a site: supervisors with an assigned site, never an administrator or office staff', () => {
  assert.deepEqual(names(siteLock(supervisor(['Majri OC']), entrySites)), ['Majri OC']);
  assert.deepEqual(names(siteLock(supervisor(['sasti ob ']), entrySites)), ['Sasti OC'], 'however the site is spelt');
  assert.deepEqual(names(siteLock(supervisor(['Dudhichua OC', 'Dudhichua East OC']), entrySites)), ['Dudhichua OC', 'Dudhichua East OC']);
  assert.deepEqual(names(siteLock({ ...supervisor([]), employeeSite: 'Majri OB' }, entrySites)), ['Majri OC'], 'else the Employee Master');
  assert.equal(siteLock(supervisor([]), entrySites), null, 'no assigned site');
  assert.equal(siteLock(supervisor(['Majri OC']), entrySites, { admin: true }), null);
  const buyer = { dieselAccess: true, dieselDesktopAccess: ['All entries', 'All entries › Purchase order', 'All entries › Vehicle fuel issue'], pulseSites: ['Majri OC'] };
  assert.equal(siteLock(buyer, entrySites), null);
  // The people the owner named are held to their site whatever is ticked for them.
  for (const [login, site] of [['GOTTAPURAVIKUMAR', 'Sasti OC'], ['rameshyadav', 'Sasti OC'], ['RahulDubey', 'Sasti OC'], ['AKHILESHSINGH', 'Majri OC'], ['RAJUKUMARSINGH', 'Majri OC']])
    assert.deepEqual(names(siteLock({ ...buyer, login, pulseSites: ['Jayant OC', 'Majri OC', 'Sasti OC'] }, entrySites)), [site], login);
  assert.equal(siteLock({ ...buyer, login: 'rahuldubey' }, entrySites, { admin: true }), null);
  assert.deepEqual(names(siteLock(buyer, entrySites, { employee: { designation: 'SUPERVISOR _ SITE' } })), ['Majri OC']);
});

test('a Majri supervisor sees and saves Majri only, whatever site was chosen before', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'diesel-lock-')), db = openHostedMasterDatabase(join(dir, 'masters.sqlite'));
  createPulseMasterStore(db).replace({ site: entrySites.map(row => ({ name: row.name })), region: [], equipment: [], employee: [], driver: [] }, new Date().toISOString());
  const profile = { login: 'supervisor', name: 'Supervisor', ...supervisor(['Majri OC']) };
  const app = createApp({ env: { WEBSITE_SITE_NAME: 'diesel', DIESEL_PUBLIC_ORIGIN: 'https://diesel.test', DIESEL_SSO_CLIENT_SECRET: 's'.repeat(43) }, sharedMasterDb: db, siteMasterDb: db, entryReviewDirectory: join(dir, 'entries'),
    fetcher: async url => url.pathname?.endsWith('/masters') ? new Response('', { status: 503 }) : Response.json({ profile, breakdowns: [] }) });
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => { await new Promise(resolve => server.close(resolve)); db.close(); await rm(dir, { recursive: true, force: true }); });
  const bowser = roleKey('Bowser operator'), base = 'http://127.0.0.1:' + server.address().port;
  const call = (path, body, site = 'Jayant') => fetch(base + path, { redirect: 'manual', method: body ? 'POST' : 'GET', body,
    headers: { Origin: 'https://diesel.test', ...(typeof body === 'string' ? { 'Content-Type': 'application/json' } : {}), cookie: '__Host-diesel_session=' + 'a'.repeat(43) + '; __Host-diesel_stock_assignment=' + encodeURIComponent(site + '.' + bowser) } });
  const page = await (await call('/entries/new/E11')).text(), form = JSON.parse(page.match(/id="fir-data">([\s\S]*?)<\/script>/)[1]);
  assert.deepEqual([form.locations, form.held], [['Majri OC'], true]);
  assert.deepEqual(Object.keys(form.storages), ['Majri OC']);
  assert.equal(form.mayPost, false, 'a supervisor’s entry waits for the office'); assert.match(page, /id="mSave">Send for Posting/);
  const actor = page.match(/id="fir" data-actor="([^"]+)"/)[1];
  const refused = await call('/entries/record/' + crypto.randomUUID(), JSON.stringify({ actor, type: 'E11', action: 'Submit', rev: 0, day: form.today, data: { source: 'Manual Entry', location: 'Sasti OC', shift: 'Morning', vehicle: 'V1', storage: 'T27', litres: 10 } }));
  assert.equal(refused.status, 422); assert.match((await refused.json()).error, /Sasti OC is not one of your locations/);
  assert.equal((await call('/workspace/role', new URLSearchParams({ site: 'Sasti', role: bowser }))).status, 400);
  assert.equal((await call('/workspace/role', new URLSearchParams({ site: 'Majri OC', role: bowser }))).status, 303);
});

test('Upendra does the office’s part of fuel issues at Dhoptala alone; his other modules keep every site', async t => {
  const fuel = 'All entries › Vehicle fuel issue', ticks = ['All entries', fuel, fuel + ' › Create', fuel + ' › Edit', 'All entries › Inter Unit Transfer', 'All entries › Inter Unit Transfer › Create'];
  const profile = { login: 'UPENDRA', name: 'UPENDRA', dieselAccess: true, dieselDesktopAccess: ticks, dieselMobileAccess: ticks, pulseSites: ['Dhoptala OC (2nd)'] };
  assert.equal(fuelOfficeSite(profile), 'Dhoptala OC (2nd)');
  for (const login of ['DINESHSAMPATSAHARE', 'ATULSHRIVASTAV', 'PRAMODANILRAOBOKDE', 'PARAGVIJAYTPOARE']) { assert.equal(fuelOfficeSite({ login }), 'Gauri Pauni OC (2nd)'); assert.equal(isSupervisor({ login, dieselAccess: true, dieselDesktopAccess: only }, { designation: 'Supervisor' }), false); }
  assert.ok(entrySites.some(row => row.name === 'Gauri Pauni OC (2nd)'));
  for (const login of ['AKHILESHSINGH', 'RajuKumarSingh']) { assert.equal(fuelOfficeSite({ login }), 'Majri OC'); assert.equal(isSupervisor({ login, dieselAccess: true, dieselDesktopAccess: only }, { designation: 'Supervisor' }), false); assert.deepEqual(names(siteLock({ login }, entrySites)), ['Majri OC']); } assert.equal(fuelOfficeSite({ login: 'bhupendrachouksey' }), undefined);
  assert.equal(isSupervisor(profile, { designation: 'Supervisor' }), false); assert.equal(siteLock(profile, entrySites, { employee: { designation: 'Supervisor' } }), null);
  const dir = await mkdtemp(join(tmpdir(), 'diesel-office-')), db = openHostedMasterDatabase(join(dir, 'masters.sqlite'));
  createPulseMasterStore(db).replace({ site: entrySites.map(row => ({ name: row.name })), region: [], equipment: [], employee: [], driver: [] }, new Date().toISOString());
  const app = createApp({ env: { WEBSITE_SITE_NAME: 'diesel', DIESEL_PUBLIC_ORIGIN: 'https://diesel.test', DIESEL_SSO_CLIENT_SECRET: 's'.repeat(43) }, sharedMasterDb: db, siteMasterDb: db, entryReviewDirectory: join(dir, 'entries'),
    fetcher: async url => url.pathname?.endsWith('/masters') ? new Response('', { status: 503 }) : Response.json({ profile, breakdowns: [] }) });
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => { await new Promise(resolve => server.close(resolve)); db.close(); await rm(dir, { recursive: true, force: true }); });
  const bowser = roleKey('Bowser operator'), base = 'http://127.0.0.1:' + server.address().port;
  const call = (path, body, role = bowser) => fetch(base + path, { redirect: 'manual', method: body ? 'POST' : 'GET', body: body && JSON.stringify(body),
    headers: { Origin: 'https://diesel.test', ...(body ? { 'Content-Type': 'application/json' } : {}), cookie: '__Host-diesel_session=' + 'a'.repeat(43) + '; __Host-diesel_stock_assignment=' + encodeURIComponent('Dhoptala OC (2nd).' + role) } });
  const page = await (await call('/entries/new/E11')).text(), form = JSON.parse(page.match(/id="fir-data">([\s\S]*?)<\/script>/)[1]);
  assert.deepEqual([form.locations, form.mayPost], [['Dhoptala OC (2nd)'], true]); assert.doesNotMatch(page, /id="pages" role="tablist" hidden/);
  for (const path of ['/entries/fuel-issue/pending', '/entries/fuel-issue/cards']) assert.equal((await call(path)).status, 200, path);
  const actor = page.match(/id="fir" data-actor="([^"]+)"/)[1];
  const other = await call('/entries/record/' + crypto.randomUUID(), { actor, type: 'E11', action: 'Submit', rev: 0, day: form.today, data: { source: 'Manual Entry', location: 'Sasti OC', shift: 'Morning', vehicle: 'V1', storage: 'T27', litres: 10, kmr: 1, time: '06:00' } });
  assert.equal(other.status, 422); assert.match((await other.json()).error, /Sasti OC is not one of your locations/);
  assert.equal((await call('/entries/record/x/delete', { actor })).status !== 200, true);
  assert.match(await (await call('/entries/new/E19', undefined, roleKey('Site Store'))).text(), /Sasti OC/);
});

test('Sonu Kumar Sharma scans and posts fuel issues for Majri OC, and stays held to Majri OC', async () => {
  const { fuelOfficeSite, isSupervisor, siteLock } = await import('./site-lock.mjs');
  const profile = { login: 'SONUKUMARSHARMA', employeeSite: 'Majri OC' }, rows = [{ site: 'Sasti', name: 'Sasti OC' }, { site: 'Majri OC', name: 'Majri OC' }];
  assert.equal(fuelOfficeSite(profile), 'Majri OC'); assert.equal(isSupervisor(profile, { designation: 'Supervisor' }), false);
  assert.deepEqual(siteLock(profile, rows, { employee: { designation: 'Supervisor' } }).map(row => row.name), ['Majri OC']);
});

test('Sonu Kumar Sharma gets every tab of Vehicle fuel issue without the Edit tick in Pulse; nobody else does', async t => {
  const { actionAllowed, apiMenus } = await import('../application-access/menu-policy.mjs');
  const fuel = 'All entries › Vehicle fuel issue', indent = 'All entries › Diesel indent', ticks = ['All entries', fuel, fuel + ' › Create', indent, indent + ' › Create'];
  const person = (login, list = ticks) => ({ login, name: login, dieselAccess: true, dieselDesktopAccess: list, dieselMobileAccess: list, employeeSite: 'Majri OC' });
  const may = (profile, part, action) => actionAllowed(apiMenus(profile), part, action);
  assert.deepEqual([may(person('SONUKUMARSHARMA'), fuel, 'Edit'), may(person('SONUKUMARSHARMA'), fuel, 'Delete'), may(person('SONUKUMARSHARMA'), indent, 'Edit')], [true, false, false]);
  assert.equal(may(person('AKHILESHSINGH'), fuel, 'Edit'), false);
  assert.equal(may(person('SONUKUMARSHARMA', ['All entries', indent, indent + ' › Create']), fuel, 'Edit'), false, 'not without the module');
  assert.equal(may(person('SONUKUMARSHARMA', ['All entries', fuel]), fuel, 'Create'), true, 'an older account keeps its actions');
  let profile = person('SONUKUMARSHARMA');
  const dir = await mkdtemp(join(tmpdir(), 'diesel-sonu-')), db = openHostedMasterDatabase(join(dir, 'masters.sqlite'));
  createPulseMasterStore(db).replace({ site: entrySites.map(row => ({ name: row.name })), region: [], equipment: [], employee: [], driver: [] }, new Date().toISOString());
  const app = createApp({ env: { WEBSITE_SITE_NAME: 'diesel', DIESEL_PUBLIC_ORIGIN: 'https://diesel.test', DIESEL_SSO_CLIENT_SECRET: 's'.repeat(43) }, sharedMasterDb: db, siteMasterDb: db, entryReviewDirectory: join(dir, 'entries'),
    fetcher: async url => url.pathname?.endsWith('/masters') ? new Response('', { status: 503 }) : Response.json({ profile, breakdowns: [] }) });
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => { await new Promise(resolve => server.close(resolve)); db.close(); await rm(dir, { recursive: true, force: true }); });
  const call = (path, session) => fetch('http://127.0.0.1:' + server.address().port + path, { redirect: 'manual',
    headers: { Origin: 'https://diesel.test', cookie: '__Host-diesel_session=' + session.repeat(43) + '; __Host-diesel_stock_assignment=' + encodeURIComponent('Majri OC.' + roleKey('Bowser operator')) } });
  const page = await (await call('/entries/new/E11', 'a')).text(), form = JSON.parse(page.match(/id="fir-data">([\s\S]*?)<\/script>/)[1]);
  assert.deepEqual([form.locations, form.mayPost], [['Majri OC'], true]); assert.doesNotMatch(page, /id="pages" role="tablist" hidden/);
  for (const path of ['/entries/fuel-issue/pending', '/entries/fuel-issue/cards']) assert.equal((await call(path, 'a')).status, 200, path);
  profile = person('AKHILESHSINGH');
  assert.equal((await call('/entries/fuel-issue/pending', 'b')).status, 403);
});

test('four people scan and post fuel issues for the sites assigned to them in Pulse, and for no other', async t => {
  const fuel = 'All entries › Vehicle fuel issue', supervisorOnly = ['Workspace', 'All entries', fuel, fuel + ' › Create'];
  const person = (login, rest) => ({ login, name: login, dieselAccess: true, dieselDesktopAccess: supervisorOnly, dieselMobileAccess: supervisorOnly, ...rest });
  for (const login of ['SHUBHAMPANDEY', 'ABHISHEKCHATURVEDI', 'MAHESHWARSETHI', 'SANJAYKUMARSHARMA']) {
    const one = person(login, { pulseSites: ['Jayant OC'] });
    assert.equal(fuelOfficeSite(one), 'Jayant OC', login); assert.equal(isSupervisor(one), false); assert.deepEqual(names(siteLock(one, entrySites)), ['Jayant OC']);
    assert.equal(fuelOfficeSite(person(login, { employeeSite: 'Sasti OB' })), 'Sasti OC', 'else the Employee Master');
    assert.deepEqual(fuelOfficeSite(person(login, { pulseSites: ['Dudhichua OC', 'Dudhichua East OC'] })), ['Dudhichua OC', 'Dudhichua East OC']);
    const none = person(login, { pulseSites: [], employeeSite: 'Head office' });
    assert.equal(fuelOfficeSite(none), undefined); assert.equal(isSupervisor(none), true, 'without a site nothing opens');
  }
  let profile = person('SHUBHAMPANDEY', { pulseSites: ['Dudhichua OC', 'Dudhichua East OC'] });
  const dir = await mkdtemp(join(tmpdir(), 'diesel-four-')), db = openHostedMasterDatabase(join(dir, 'masters.sqlite'));
  createPulseMasterStore(db).replace({ site: entrySites.map(row => ({ name: row.name })), region: [], equipment: [], employee: [], driver: [] }, new Date().toISOString());
  const app = createApp({ env: { WEBSITE_SITE_NAME: 'diesel', DIESEL_PUBLIC_ORIGIN: 'https://diesel.test', DIESEL_SSO_CLIENT_SECRET: 's'.repeat(43) }, sharedMasterDb: db, siteMasterDb: db, entryReviewDirectory: join(dir, 'entries'),
    fetcher: async url => url.pathname?.endsWith('/masters') ? new Response('', { status: 503 }) : Response.json({ profile, breakdowns: [] }) });
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => { await new Promise(resolve => server.close(resolve)); db.close(); await rm(dir, { recursive: true, force: true }); });
  const call = (path, session, body) => fetch('http://127.0.0.1:' + server.address().port + path, { redirect: 'manual', method: body ? 'POST' : 'GET', body: body && JSON.stringify(body),
    headers: { Origin: 'https://diesel.test', ...(body ? { 'Content-Type': 'application/json' } : {}), cookie: '__Host-diesel_session=' + session.repeat(43) + '; __Host-diesel_stock_assignment=' + encodeURIComponent('Sasti.' + roleKey('Bowser operator')) } });
  const page = await (await call('/entries/new/E11', 'a')).text(), form = JSON.parse(page.match(/id="fir-data">([\s\S]*?)<\/script>/)[1]);
  assert.deepEqual([[...form.locations].sort(), form.mayPost], [['Dudhichua East OC', 'Dudhichua OC'], true]); assert.doesNotMatch(page, /id="pages" role="tablist" hidden/);
  for (const path of ['/entries/fuel-issue/pending', '/entries/fuel-issue/cards']) assert.equal((await call(path, 'a')).status, 200, path);
  const actor = page.match(/id="fir" data-actor="([^"]+)"/)[1];
  const other = await call('/entries/record/' + crypto.randomUUID(), 'a', { actor, type: 'E11', action: 'Submit', rev: 0, day: form.today, data: { source: 'Manual Entry', location: 'Sasti OC', shift: 'Morning', vehicle: 'V1', storage: 'T27', litres: 10, kmr: 1, time: '06:00' } });
  assert.equal(other.status, 422); assert.match((await other.json()).error, /Sasti OC is not one of your locations/);
  profile = person('SHUBHAMPANDEY', { pulseSites: [] });
  assert.equal((await call('/entries/fuel-issue/pending', 'b')).status, 403);
});

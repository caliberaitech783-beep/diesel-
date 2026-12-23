import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../../server.mjs';
import { openHostedMasterDatabase } from '../masters/hosted-master-storage.mjs';
import { openItemSubmissions } from '../masters/item-submissions.mjs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { createHrEmployees, notListed, readHrEmployees } from './hr-employees.mjs';
import '../theme/assets/smart-search.js';
import { roleKey } from '../entries/review-masters.mjs';
import { matching } from '../pulse-masters/pulse-master-rules.mjs';
import { pulseMaster } from '../pulse-masters/pulse-master-catalog.mjs';

const line = (employeeId, name, rest = {}) => ({ employeeId, name, site: 'Sasti OB', designation: '', department: '', category: '', status: 'ACTIVE', contact: '9999999999', ...rest });
const payload = { employees: [line('CMLL22477', 'ABHAY KUMAR'), line('CMLL1862', 'KALLA SRINU', { designation: 'VOLVO DRIVER' }), line('CMLL500', 'GONE MAN', { status: 'LEFT' }),
  line('CMLL600', 'OFFICE MAN', { designation: 'HELPER', site: 'Dudhichua OB East' }), line('CMLL700', 'FIRST PERSON'), line('CMPL700', 'SECOND PERSON')] };
const key = 'k'.repeat(40);

test('HR people: working ones only, a number held by two people is left out, and no contact is kept', () => {
  const people = readHrEmployees(payload);
  assert.deepEqual(people.map(row => row.empId), ['CMLL22477', 'CMLL1862', 'CMLL600']);
  assert.equal(people[0].site, 'Sasti OC'); assert.equal(people[2].site, 'Dudhichua East OC');
  assert.ok(!JSON.stringify(people).includes('9999999999'));
  assert.throws(() => readHrEmployees({ employees: [] }));
  assert.deepEqual(notListed(people, [{ empId: '1862' }]).map(row => row.empId), ['CMLL22477', 'CMLL600']);
});

test('without the key HR is never asked', async () => {
  const hr = createHrEmployees({ db: new DatabaseSync(':memory:'), fetcher: () => assert.fail('asked') });
  await hr.ensure(); assert.deepEqual(hr.drivers([]), []); assert.equal(hr.state(), 'no key');
});

test('the HR list is read with its key, kept over a restart, and a failure keeps the last list', async () => {
  const db = new DatabaseSync(':memory:'); let clock = 1e12, up = true, asked = 0;
  const fetcher = async (url, options) => { asked++; assert.equal(url.pathname, '/api/integrations/mis/employees'); assert.equal(options.headers['X-MIS-Sync-Key'], key); assert.equal(options.method, undefined);
    return up ? Response.json(payload) : new Response('', { status: 401 }); };
  const hr = createHrEmployees({ db, key, fetcher, now: () => clock });
  await hr.ensure(); await hr.ensure(); assert.equal(asked, 1);
  assert.deepEqual(hr.drivers([{ empId: '1862', name: 'KALLA SRINU' }]).map(row => [row.empId, row.name, row.source]), [['CMLL22477', 'ABHAY KUMAR', 'HR']]);
  assert.equal(createHrEmployees({ db, key, fetcher }).people().length, 3);
  up = false; clock += 16 * 60_000; await hr.ensure(); await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(hr.people().length, 3); assert.equal(hr.state(), 'HR refused the key'); assert.ok(!hr.state().includes(key));
});

test('an ID that no one has never shows a person with a similar number', () => {
  const employee = pulseMaster('employee'), rows = [{ empId: 'CMPL12777', name: 'RAJINDER SINGH' }];
  assert.deepEqual(matching(employee, rows, 'CMPL22477'), []);
  assert.equal(matching(employee, rows, '1277').length, 1);
  assert.equal(matching(employee, rows, 'rajindar').length, 1, 'names still forgive a slip');
});

test('a person only HR has is in the Driver Master and is found by ID on the Vehicle fuel issue; the Employee Master stays as Pulse sends it', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'diesel-hr-')), db = openHostedMasterDatabase(join(dir, 'masters.sqlite'));
  const itemSubmissions = await openItemSubmissions(join(dir, 'items'));
  const feed = { masters: { region: [], site: [{ name: 'Sasti OC' }], equipment: [], shift: [], employee: [{ empId: 'CMPL12777', name: 'RAJINDER SINGH', site: 'Sasti OC' }], driver: [{ empId: '1862', name: 'KALLA SRINU', site: 'Sasti OC' }] }, erpDrivers: true };
  const app = createApp({
    env: { WEBSITE_SITE_NAME: 'diesel', DIESEL_PUBLIC_ORIGIN: 'https://diesel.test', DIESEL_SSO_CLIENT_SECRET: 's'.repeat(43), DIESEL_ALLOWED_PULSE_LOGINS: 'admin', DIESEL_HR_SYNC_KEY: key },
    itemSubmissions, sharedMasterDb: db, entryReviewDirectory: join(dir, 'entries'),
    fetcher: async (url, options) => {
      if (url.pathname.startsWith('/api/integrations/mis/')) return Response.json(payload);
      if (url.pathname.endsWith('/masters')) return Response.json(feed);
      return Response.json(url.pathname.endsWith('/validate') ? { profile: { login: 'admin', name: 'Admin' } } : { breakdowns: [] });
    },
  });
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => { await new Promise(resolve => server.close(resolve)); db.close(); await rm(dir, { recursive: true, force: true }); });
  const get = async path => (await fetch('http://127.0.0.1:' + server.address().port + path, { redirect: 'manual', headers: { cookie: '__Host-diesel_session=' + 'a'.repeat(43) + '; __Host-diesel_stock_assignment=' + encodeURIComponent('Sasti.' + roleKey('Bowser operator')) } })).text();
  const drivers = await get('/pulse-masters?master=driver&q=CMPL22477');
  assert.match(drivers, /ABHAY KUMAR/); assert.doesNotMatch(drivers, /KALLA SRINU/);
  assert.doesNotMatch(await get('/pulse-masters?master=employee'), /ABHAY KUMAR/);
  for (const typed of ['22477', 'CMPL22477', 'CMLL22477']) assert.equal(JSON.parse(await get('/entries/fuel-issue/person.json?id=' + typed)).person?.name, 'ABHAY KUMAR', typed);
  assert.equal(JSON.parse(await get('/entries/fuel-issue/person.json?id=CMLL1862')).person.id, '1862', 'Pulse is not doubled by HR');
  const health = JSON.parse(await get('/healthz'));
  assert.equal(health.hrEmployees, 'ready'); assert.ok(health.pulseMasters.fetchedAt); assert.equal(health.pulseMasters.failed, undefined);
});

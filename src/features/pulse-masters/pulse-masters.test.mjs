import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createApp } from '../../server.mjs';
import { openHostedMasterDatabase } from '../masters/hosted-master-storage.mjs';
import { openItemSubmissions } from '../masters/item-submissions.mjs';
import { driversForSite, forSite, matching, readPulseMasters } from './pulse-master-rules.mjs';
import { createPulseMasterStore } from './pulse-master-store.mjs';
import { pulseMaster } from './pulse-master-catalog.mjs';

const origin = 'https://diesel.test';
let erpDrivers = true;
const feed = () => ({ masters: {
  region: [{ id: '1', name: 'Western Coalfields Limited', code: 'WCL', state: 'MH / MP', sites: 'Sasti OC | Majri OC' }],
  site: [{ name: 'Sasti OC', region: 'Western Coalfields Limited', regionCode: 'WCL', state: 'MH / MP' },
    { name: 'Majri OC', region: 'Western Coalfields Limited', regionCode: 'WCL', state: 'MH / MP' }],
  equipment: [{ door: 'T-101', reg: 'MH34AB1234', currentLocation: 'Sasti OC', make: 'Volvo', model: 'FMX 500' },
    { door: 'T-202', reg: 'MH34CD5678', currentLocation: 'Majri OC', make: 'Volvo', model: 'FMX 460' }],
  employee: [{ empId: 'E001', name: 'Ravi Kumar', site: 'Sasti OC', designation: 'TIPPER DRIVER', phone: '9000000001', passwordHash: 'never' },
    { empId: 'E002', name: 'Anita Rao', site: 'Majri OC', designation: 'Store Keeper' }],
  driver: [{ empId: 'D200', name: 'Mahesh Patel', site: 'Majri OC', vehicle: 'EX-7', lastDate: '2026-11-20', source: 'Equipment logbook' },
    { empId: 'E001', name: 'Ravi Kumar', site: 'Sasti OC', vehicle: 'T-101', lastDate: '2026-11-18', source: 'Vehicle logbook', designation: 'TIPPER DRIVER', phone: '=9000000001' }],
  shift: [{ site: 'Sasti OC', shiftName: 'First', shiftCode: 'A', startTime: '06:00', endTime: '14:00', status: 'Active' },
    { site: 'Majri OC', shiftName: 'Night', shiftCode: 'C', startTime: '22:00', endTime: '06:00', status: 'Active' }],
  company: [{ code: 'CMLL', name: 'Caliber Mining and Logistics Ltd', city: 'Chandrapur', bankAccountNo: 'never' }],
}, erpDrivers });

test('a Pulse master copy keeps only listed columns and rejects an incomplete reply', () => {
  const copy = readPulseMasters(feed());
  assert.equal(copy.employee[0].passwordHash, undefined);
  assert.equal(copy.employee[0].phone, '9000000001');
  assert.throws(() => readPulseMasters({ masters: { region: [] } }));
  const { company, ...older } = feed().masters;
  assert.deepEqual(readPulseMasters({ masters: older }).company, [], 'a Pulse reply from before the Company Master still loads');
  assert.throws(() => readPulseMasters({ profile: { login: 'maker' } }));
  const equipment = pulseMaster('equipment');
  assert.deepEqual(forSite(equipment, copy.equipment, ['Sasti']).map(row => row.door), ['T-101']);
  assert.deepEqual(forSite(equipment, copy.equipment, ['Majri OC', undefined]).map(row => row.door), ['T-202']);
  assert.equal(forSite(equipment, copy.equipment, []).length, 2);
  assert.equal(forSite(pulseMaster('region'), copy.region, ['Sasti']).length, 1);
});

test('the Driver Master finds a driver by the ID HR shows, and at the site the person is posted to now', () => {
  const driver = pulseMaster('driver'), rows = [{ empId: 'CMPL12740', name: 'Other', site: 'Majri OC' }, { empId: 'CMPL1274', name: 'Ramesh Kumar', site: 'Jayant OB' }];
  for (const typed of ['CMLL1274', 'cmll-1274', '1274', 'CMPL1274']) assert.equal(matching(driver, rows, typed)[0].name, 'Ramesh Kumar', typed);
  assert.equal(matching(driver, [{ empId: '1274', name: 'Bare number' }], 'CMLL1274').length, 1);
  assert.equal(matching(driver, rows, '274').length, 2, 'a part of an ID still searches');
  const employees = [{ empId: 'CMLL1274', site: 'Sasti OC' }, { empId: 'CMPL12740', site: 'Majri OC' }];
  assert.deepEqual(driversForSite(driver, rows, employees, ['Sasti']).map(row => row.name), ['Ramesh Kumar']);
  assert.deepEqual(driversForSite(driver, rows, employees, ['Jayant OB']).map(row => row.name), ['Ramesh Kumar'], 'the last logbook site still counts');
  assert.deepEqual(driversForSite(driver, rows, employees, ['Dhoptala']), []);
  assert.equal(driversForSite(driver, rows, employees, []).length, 2);
});

test('Master Data lists the Pulse Location, Region, Equipment, Employee and Driver masters read-only', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'diesel-pulse-masters-'));
  const db = openHostedMasterDatabase(join(dir, 'masters.sqlite'));
  const itemSubmissions = await openItemSubmissions(join(dir, 'previous'));
  const profiles = {
    a: { login: 'admin', name: 'Admin' },
    v: { login: 'viewer', dieselMasterAccess: [{ site: 'Sasti', role: 'viewer', projectName: 'Sasti OC', client: 'WCL' }] },
    x: { login: 'excluded' },
  };
  let pulseUp = true, fetched = 0, clock = Date.parse('2026-11-19T10:00:00Z');
  const currentFeed = feed();
  const app = createApp({
    env: { WEBSITE_SITE_NAME: 'diesel', DIESEL_PUBLIC_ORIGIN: origin, DIESEL_SSO_CLIENT_SECRET: 's'.repeat(43), DIESEL_ALLOWED_PULSE_LOGINS: 'admin', DIESEL_PULSE_ACCESS: 'listed' },
    itemSubmissions, sharedMasterDb: db, pulseMasterClock: () => clock,
    fetcher: async (url, options) => {
      const { grant } = JSON.parse(options.body);
      if (url.pathname.endsWith('/masters')) {
        assert.equal(options.headers.Authorization, 'Bearer ' + 's'.repeat(43));
        fetched++;
        return pulseUp ? Response.json(currentFeed) : new Response('', { status: 503 });
      }
      const profile = profiles[grant[0]];
      return profile ? Response.json({ profile }) : new Response('', { status: 401 });
    },
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => { await new Promise(resolve => server.close(resolve)); db.close(); await rm(dir, { recursive: true, force: true }); });
  const address = 'http://127.0.0.1:' + server.address().port;
  const req = (path, who, options = {}) => fetch(address + path, { redirect: 'manual', ...options,
    headers: { cookie: who ? '__Host-diesel_session=' + who.repeat(43) : '', ...options.headers } });
  const page = async (path, who) => (await req(path, who)).text();

  assert.equal((await req('/pulse-masters?master=site')).status, 303);
  assert.equal((await req('/pulse-masters?master=site', 'x')).status, 303);
  assert.equal((await req('/pulse-masters?master=item-master', 'a')).status, 400);

  const sidebar = await page('/master-data', 'a');
  const order = ['Account Master', 'Company Master', 'Driver Master', 'Employee Master', 'Equipment Master', 'Item Master', 'Location Master', 'Region Master', 'Shift Master', 'Tax Master (TDS)']
    .map(name => sidebar.indexOf('>' + name + '<'));
  assert.ok(order.every((position, index) => position > 0 && (!index || position > order[index - 1])), 'Master Data mixes Pulse and Diesel masters alphabetically');
  assert.doesNotMatch(sidebar, /Document Numbering Master|Measuring Instrument Master|Reason Code Master|Tolerance and Alert Master|Transport Freight Master|Volume Correction Table/, 'the six masters taken off Master Data are not shown as cards or in its menu');

  const equipment = await page('/pulse-masters?master=equipment', 'a');
  assert.match(equipment, /T-101/);
  assert.match(equipment, /T-202/);
  assert.match(equipment, /data-live-records/);
  assert.match(equipment, /live-records.js/);
  assert.match(equipment, /<aside class="sidebar" id="masters-sidebar" hidden>/);
  assert.match(equipment, /<h1[^>]*>Equipment Master<\/h1>\s*<form class="pulse-search"/);
  assert.equal([...equipment.slice(equipment.indexOf('<main')).matchAll(/type="search"/g)].length, 1);
  assert.doesNotMatch(equipment, /<label>Search|<button>Search<\/button>/);
  assert.match(equipment, /data-export-source="\/pulse-masters\/records\?master=equipment"/);
  assert.match(equipment, /<summary>Download<\/summary>/);
  for (const format of ['Excel', 'PDF']) assert.match(equipment, new RegExp('aria-label="Download ' + format + '"'));
  assert.doesNotMatch(equipment, /aria-label="Download CSV"/, 'no CSV download');
  assert.doesNotMatch(equipment, /data-live-status|>Live</);
  assert.doesNotMatch(equipment, /From Pulse|Fetched|Refresh from Pulse|Make changes in Pulse/);
  assert.doesNotMatch(equipment, /Save for review|data-import-format/);
  assert.match(await page('/pulse-masters?master=site', 'a'), /Majri OC/);
  assert.match(await page('/pulse-masters?master=region', 'a'), /Western Coalfields Limited/);
  const drivers = await page('/pulse-masters?master=driver', 'a');
  assert.match(drivers, /Mahesh Patel/);
  assert.match(drivers, /Last vehicle/);
  assert.match(drivers, /EX-7/);
  assert.match(drivers, /2026-11-20/);
  assert.match(drivers, /TIPPER DRIVER/);
  assert.doesNotMatch(drivers, /only directory drivers/);
  assert.match(await page('/pulse-masters?master=driver', 'v'), /Ravi Kumar/);
  assert.doesNotMatch(await page('/pulse-masters?master=driver', 'v'), /Mahesh Patel/);
  const shifts = await page('/pulse-masters?master=shift', 'a');
  assert.match(shifts, /Shift code/);
  assert.match(shifts, /22:00/);
  assert.doesNotMatch(await page('/pulse-masters?master=shift', 'v'), /22:00/);
  const companies = await page('/pulse-masters?master=company', 'a');
  assert.match(companies, /Caliber Mining and Logistics Ltd/);
  assert.match(companies, /GST registration no\./);
  assert.doesNotMatch(companies, /never/);
  assert.equal(fetched, 1, 'one Pulse read serves every master while the copy is fresh');
  const searched = await page('/pulse-masters?master=equipment&q=fmx+460', 'a');
  assert.match(searched, /T-202/);
  assert.doesNotMatch(searched, /T-101/);

  const viewer = await page('/pulse-masters?master=employee', 'v');
  assert.match(viewer, /Ravi Kumar/);
  assert.doesNotMatch(viewer, /Anita Rao/);
  assert.match(viewer, /Site · Sasti/);
  assert.match(await page('/pulse-masters?master=site', 'v'), /Majri OC/);

  const exported = await req('/pulse-masters/records?master=employee', 'v', { headers: { Accept: 'application/json' } });
  assert.equal(exported.headers.get('cache-control'), 'no-store');
  const data = await exported.json();
  assert.deepEqual(data.columns, pulseMaster('employee').columns.map(([, label]) => label));
  assert.equal(data.records.length, 1);
  assert.equal(new Map(data.records[0].fields).get('Employee name'), 'Ravi Kumar');
  assert.doesNotMatch(JSON.stringify(data), /Anita Rao|passwordHash/);
  assert.equal((await req('/pulse-masters/records?master=employee', undefined, { headers: { Accept: 'application/json' } })).status, 401);

  const csv = await req('/pulse-masters/download?master=driver', 'a');
  assert.match(csv.headers.get('content-type'), /text\/csv/);
  const text = await csv.text();
  assert.match(text, /Emp code,Driver name,Last site,Last vehicle,Last logbook date,Source/);
  assert.match(text, /'=9000000001/);

  assert.equal((await req('/pulse-masters/refresh', 'a', { method: 'POST' })).status, 404);

  currentFeed.masters.equipment[0].model = 'FMX Live';
  currentFeed.masters.employee[0].name = 'Ravi Updated';
  clock += 30_000;
  const updated = await Promise.all([
    page('/pulse-masters?master=equipment', 'a'), page('/pulse-masters?master=employee', 'v'),
  ]);
  assert.match(updated[0], /FMX Live/);
  assert.match(updated[1], /Ravi Updated/);
  assert.doesNotMatch(updated[1], /Anita Rao/);
  assert.equal(fetched, 2, 'automatic reads share one fresh copy across all masters');

  currentFeed.masters.driver[0].name = 'Updated driver';
  clock += 30_000;
  assert.match(await (await req('/pulse-masters/download?master=driver', 'a')).text(), /Updated driver/);
  assert.equal(fetched, 3, 'downloads fetch current data too');

  // The ERP availability notice is preserved while automatic retries continue.
  currentFeed.erpDrivers = false;
  clock += 30_000;
  assert.match(await page('/pulse-masters?master=driver', 'a'), /only directory drivers are shown/);
  assert.doesNotMatch(await page('/pulse-masters?master=site', 'a'), /only directory drivers/);
  assert.equal(fetched, 4);
  clock += 30_000;
  currentFeed.erpDrivers = true;
  assert.doesNotMatch(await page('/pulse-masters?master=driver', 'a'), /only directory drivers/);
  assert.equal(fetched, 5);

  pulseUp = false;
  clock += 30_000;
  const stale = await page('/pulse-masters?master=equipment', 'a');
  assert.match(stale, /Pulse could not be reached just now/);
  assert.match(stale, /T-101/, 'the last fetched copy stays available');
  assert.doesNotMatch(stale, /data-live-status|>Live</);
  assert.equal(fetched, 6);
  await page('/pulse-masters?master=employee', 'v');
  assert.equal(fetched, 6, 'an outage retries at the next interval instead of on every user request');
  // With Pulse down, a download gives the last fetched copy and says so.
  const staleCsv = await req('/pulse-masters/download?master=driver', 'a');
  assert.equal(staleCsv.status, 200);
  assert.match(staleCsv.headers.get('content-disposition'), /last fetched copy/);
  const staleJson = await (await req('/pulse-masters/records?master=driver', 'a')).json();
  assert.match(staleJson.note, /^Pulse could not be reached · downloaded the copy fetched at \d{1,2}:\d{2} (AM|PM) on \d{2}-\d{2}-\d{4}\.$/);
  assert.ok(staleJson.records.length > 0);
  pulseUp = true;
  clock += 30_000;
  const recovered = await page('/pulse-masters?master=equipment', 'a');
  assert.doesNotMatch(recovered, /could not be reached|Reconnecting/);
  assert.match(recovered, /FMX Live/);
  assert.equal(fetched, 7, 'automatically recovers without a manual refresh');
});

test('a Pulse master takes records added by hand or from a file, keeps them across fetches, and starts with the CMPL locations', async t => {
  const { pulseImportRows } = await import('../master-data/assets/pulse-import-rows.mjs');
  const dir = await mkdtemp(join(tmpdir(), 'diesel-pulse-additions-'));
  const db = openHostedMasterDatabase(join(dir, 'masters.sqlite'));
  const itemSubmissions = await openItemSubmissions(join(dir, 'previous'));
  let clock = Date.parse('2026-11-24T10:00:00Z');
  const app = createApp({
    env: { WEBSITE_SITE_NAME: 'diesel', DIESEL_PUBLIC_ORIGIN: origin, DIESEL_SSO_CLIENT_SECRET: 's'.repeat(43), DIESEL_ALLOWED_PULSE_LOGINS: 'admin', DIESEL_PULSE_ACCESS: 'listed' },
    itemSubmissions, sharedMasterDb: db, pulseMasterClock: () => clock,
    fetcher: async url => url.pathname.endsWith('/masters') ? Response.json(feed()) : Response.json({ profile: { login: 'admin', name: 'Admin' } }),
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => { await new Promise(resolve => server.close(resolve)); db.close(); await rm(dir, { recursive: true, force: true }); });
  const address = 'http://127.0.0.1:' + server.address().port;
  const req = (path, options = {}) => fetch(address + path, { redirect: 'manual', ...options,
    headers: { cookie: '__Host-diesel_session=' + 'a'.repeat(43), Origin: origin, ...options.headers } });
  const sites = async () => await (await req('/pulse-masters?master=site')).text();

  const first = await sites();
  for (const name of ['CMPL Madhya Pradesh', 'CMPL Nagpur', 'CMPL Chandrapur', 'Sasti OC']) assert.match(first, new RegExp('<th scope="row">' + name));
  assert.match(first, /Add a record manually/);
  assert.match(first, /<th[^>]*>GST No\.<\/th>/);
  for (const gst of ['23AAFCC6938B2ZX', '27AAFCC6938B2ZP', '27AAFCC6938B1ZQ']) assert.match(first, new RegExp('>' + gst + '<'));
  assert.match(first, /id="pulse-import-file"/);

  const add = fields => req('/pulse-masters/add', { method: 'POST', body: new URLSearchParams({ master: 'site', ...fields }) });
  assert.equal((await req('/pulse-masters/add', { method: 'POST', body: new URLSearchParams({ master: 'site', name: 'Head Office' }), headers: { Origin: 'https://elsewhere.test' } })).status, 403);
  assert.match(decodeURIComponent((await add({ name: 'Head Office', region: 'Corporate', state: 'MH', secret: 'x' })).headers.get('location')), /done=1\+record\+added\./);
  assert.match(decodeURIComponent((await add({ name: 'sasti oc' })).headers.get('location')), /0\+records\+added,\+1\+already\+listed/);
  assert.match(decodeURIComponent((await add({ name: ' ', region: 'X' })).headers.get('location')), /Every\+record\+needs\+Location/);

  const rows = pulseImportRows([['', ''], ['Region', 'LOCATION', 'Unknown'], ['WCL', 'Depot One', 'x'], ['', '', ''], ['NCL', 'Depot Two', 'y']], pulseMaster('site').columns);
  assert.deepEqual(rows, [{ region: 'WCL', name: 'Depot One' }, { region: 'NCL', name: 'Depot Two' }]);
  assert.throws(() => pulseImportRows([['Region'], ['WCL']], pulseMaster('site').columns), /include "Location"/);
  const imported = await req('/pulse-masters/import', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ master: 'site', records: [...rows, { name: 'Head Office' }] }) });
  assert.deepEqual(await imported.json(), { message: '2 records added, 1 already listed and skipped.' });
  assert.equal((await req('/pulse-masters/import', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ master: 'site', records: [] }) })).status, 422);

  clock += 60_000;
  const later = await sites();
  assert.match(later, /<th scope="row">Depot Two <small class="record-incomplete" title="Added in Diesel by Admin">Added in Diesel<\/small>/, 'kept after Pulse is fetched again');
  assert.doesNotMatch(later, /Sasti OC <small/);
  const id = /name="id" value="(\d+)"><button class="pulse-remove" aria-label="Remove CMPL Nagpur"/.exec(later)[1];
  await req('/pulse-masters/remove', { method: 'POST', body: new URLSearchParams({ master: 'site', id }) });
  assert.doesNotMatch(await sites(), /CMPL Nagpur/);
  assert.match(await (await req('/pulse-masters/download?master=site')).text(), /Depot One,WCL/);
});

test('offices added before the GST No. column get their numbers once, and a typed number is kept', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(':memory:');
  const store = createPulseMasterStore(db);
  store.seed('cmpl-locations', 'site', [{ name: 'CMPL Nagpur', state: 'MH' }, { name: 'CMPL Chandrapur', state: 'MH' }], '2026-11-24T00:00:00Z');
  const id = store.read('site').records.find(r => r.name === 'CMPL Chandrapur').addedInDiesel;
  db.prepare('UPDATE pulse_master_additions SET record=? WHERE id=?').run(JSON.stringify({ name: 'CMPL Chandrapur', state: 'MH', gstNo: 'TYPED' }), id);
  const numbers = [{ name: 'CMPL Nagpur', gstNo: '27AAFCC6938B2ZP' }, { name: 'CMPL Chandrapur', gstNo: '27AAFCC6938B1ZQ' }];
  store.fillOnce('cmpl-gst', 'site', 'gstNo', numbers);
  const gst = () => Object.fromEntries(store.read('site').records.map(r => [r.name, r.gstNo]));
  assert.deepEqual(gst(), { 'CMPL Nagpur': '27AAFCC6938B2ZP', 'CMPL Chandrapur': 'TYPED' });
  db.prepare("UPDATE pulse_master_additions SET record=? WHERE id<>?").run(JSON.stringify({ name: 'CMPL Nagpur', state: 'MH', gstNo: '' }), id);
  store.fillOnce('cmpl-gst', 'site', 'gstNo', numbers);
  assert.equal(gst()['CMPL Nagpur'], '', 'runs only once');
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { filterRegister, registerFilters, recordLocation, locationFilter } from './entry-register.mjs';
import { registerPage } from './entry-page.mjs';

const row = (id, site, type = 'E1', data = {}) => ({ id, site, type, rev: 1, day: '2026-12-01', status: 'Posted', number: id, data: { litres: 100, ...data }, result: {}, history: [] });
const rows = [row('jay', 'Jayant'), row('dudh', 'Dudhichua OC'), row('sasti', 'Sasti OC'), row('majri', 'Majri OC'),
  // A delivery schedule names its own location, which stands over its site's.
  row('ds', 'Jayant', 'E4', { location: 'CMPL Madhya Pradesh' })];

test('a register can be narrowed to one location, on the page and in its downloads', () => {
  assert.equal(locationFilter('CMPL Nagpur'), 'CMPL Nagpur');
  assert.equal(locationFilter('Somewhere else'), '', 'an unknown location is no filter');
  assert.deepEqual(rows.map(recordLocation), ['CMPL Madhya Pradesh', 'CMPL Madhya Pradesh', 'CMPL Nagpur', 'CMPL Nagpur', 'CMPL Madhya Pradesh']);

  const under = location => filterRegister(rows, null, registerFilters({ location })).map(found => found.id);
  assert.deepEqual(under('CMPL Nagpur'), ['sasti', 'majri']);
  assert.deepEqual(under('CMPL Madhya Pradesh'), ['jay', 'dudh', 'ds']);
  assert.deepEqual(under('CMPL Chandrapur'), []);
  assert.equal(under('').length, 5);
  assert.deepEqual(filterRegister(rows, 'E1', registerFilters({ location: 'CMPL Madhya Pradesh', q: 'dudh' })).map(found => found.id), ['dudh'], 'it works with the other filters');

  const actor = { site: 'Jayant', profile: 'site-in-charge', id: 'Jayant-site-in-charge', name: 'Site In-charge' };
  const page = registerPage(actor, rows, 'E1', { location: 'CMPL Nagpur' });
  assert.match(page, /<select name="location" aria-label="Location"><option value="">All locations<\/option><option value="CMPL Chandrapur">CMPL Chandrapur<\/option><option value="CMPL Madhya Pradesh">CMPL Madhya Pradesh<\/option><option value="CMPL Nagpur" selected>CMPL Nagpur<\/option><\/select>/);
  assert.match(page, /<h2>Records <small>2<\/small><\/h2>/);
  assert.match(page, /export\.xlsx\?[^"]*location=CMPL\+Nagpur/, 'the downloads carry the location');
  assert.match(page, /Clear filters/);
  assert.match(registerPage(actor, rows, null, {}), /<option value="" selected>All locations<\/option>/);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { filterRegister, registerFilters, recordLocation, locationFilter } from './entry-register.mjs';
import { registerPage } from './entry-page.mjs';

const row = (id, site, type = 'E1', data = {}) => ({ id, site, type, rev: 1, day: '2026-12-01', status: 'Posted', number: id, data: { litres: 100, ...data }, result: {}, history: [] });
const rows = [row('jay', 'Jayant'), row('dudh', 'Dudhichua OC'), row('sasti', 'Sasti OC'), row('majri', 'Majri OC'),
  // A delivery \/ diversion schedule names its own location, which stands over its site's.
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
  assert.match(page, /<select name="location" aria-label="Location" multiple data-ticks="All locations"><optgroup label="CMPL Chandrapur"><option value="CMPL Chandrapur">All of CMPL Chandrapur<\/option><\/optgroup><optgroup label="CMPL Madhya Pradesh">.*<optgroup label="CMPL Nagpur"><option value="CMPL Nagpur" selected>All of CMPL Nagpur<\/option>/);
  // Each site under a location is in the same list, and narrows the register to that site.
  assert.match(page, /<option value="Jayant OC">Jayant OC<\/option>/);
  assert.deepEqual(under('Majri OC'), ['majri']);
  assert.deepEqual(under('Jayant OC'), ['jay', 'ds']);
  assert.match(registerPage(actor, rows, 'E1', { location: 'Majri OC' }), /<option value="Majri OC" selected>Majri OC<\/option>|<h2>Records <small>1<\/small>/);
  assert.match(page, /<h2>Records <small>2<\/small><\/h2>/);
  assert.match(page, /export\.xlsx\?[^"]*location=CMPL\+Nagpur/, 'the downloads carry the location');
  assert.match(page, /Clear filters/);
  assert.match(registerPage(actor, rows, null, {}), /<select name="location" aria-label="Location" multiple data-ticks="All locations">/);
  assert.doesNotMatch(registerPage(actor, rows, null, {}), /<optgroup[^>]*>[^]*? selected>/, 'nothing ticked: all locations');
  // Several locations or sites ticked at once.
  assert.deepEqual(filterRegister(rows, null, registerFilters({ location: ['Majri OC', 'Jayant OC'] })).map(found => found.id).sort(), ['ds', 'jay', 'majri']);
  assert.deepEqual(filterRegister(rows, null, registerFilters({ location: 'CMPL Nagpur,Jayant OC' })).map(found => found.id).sort(), ['ds', 'jay', 'majri', 'sasti']);
  const both = registerPage(actor, rows, 'E1', { location: ['Majri OC', 'Sasti OC'] });
  assert.match(both, /<option value="Majri OC" selected>/); assert.match(both, /<option value="Sasti OC" selected>/);
});

test('a list is searched by number, party, vehicle or the number of a linked entry, in any word order', () => {
  const indent = { ...row('i1', 'Jayant'), number: 'CMLL/IND/JOC/26-27/00007' };
  const order = { ...row('p1', 'Jayant', 'E2', { indent: 'i1', supplier: 'Reliance Industries Ltd (BG)' }), number: 'CMLL/POD/JOC/26-27/00003' };
  const gate = { ...row('m1', 'Jayant', 'E18', { vehicleNo: 'GJ39TA0550', transporter: 'Sandeep Gasolenes' }), number: 'CMLL/MI/JOC/26-27/00001' };
  const all = [indent, order, gate];
  const find = q => filterRegister(all, null, registerFilters({ q }), all).map(found => found.id).toSorted();
  assert.deepEqual(find('00003'), ['p1'], 'by number');
  assert.deepEqual(find('reliance bg'), ['p1'], 'by party, words in any order and without punctuation');
  assert.deepEqual(find('gj39 ta 0550'), ['m1'], 'by vehicle, however it is spaced');
  assert.deepEqual(find('sandeep'), ['m1'], 'by transporter');
  assert.deepEqual(find('IND 00007'), ['i1', 'p1'], 'a purchase order is found by its indent number');
  assert.deepEqual(find('reliance sandeep'), [], 'every word must be found on the same entry');
  const page = registerPage({ site: 'Jayant', profile: 'procurement-executive', id: 'x', name: 'Buyer' }, all, 'E2', { q: 'reliance' }, all);
  assert.match(page, /placeholder="Search number, party or vehicle"/);
  assert.match(page, /<a href="\/entries\/type\/E2\?clear=1" data-clear-filters>Clear filters<\/a>/);
});

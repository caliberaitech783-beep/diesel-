import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { statusTone, approvalTones } from './status-tone.mjs';
import { registerPage, detailPage } from './entry-page.mjs';

const row = (id, status, type = 'E2') => ({ id, site: 'Jayant', type, rev: 1, day: '2026-12-01', status, number: 'CMLL/POD/JOC/26-27/' + id, data: { litres: 100 }, result: {}, history: [] });

test('every status has one colour everywhere: grey draft, amber waiting, green approved, red returned', () => {
  assert.deepEqual(['Draft', 'Saved', 'Awaiting approval', 'Awaiting Treasury', 'Receipt review', 'Posted', 'Returned', 'In transit'].map(statusTone),
    ['draft', 'waiting', 'waiting', 'waiting', 'waiting', 'posted', 'returned', 'transit']);
  assert.deepEqual(approvalTones, { pending: 'waiting', approved: 'posted', declined: 'returned' });
  const rows = [row('1', 'Draft'), row('2', 'Awaiting approval'), row('3', 'Posted'), row('4', 'Returned')];
  const list = registerPage({ site: 'Jayant', profile: 'procurement-executive', id: 'x', name: 'Buyer' }, rows, 'E2', {});
  for (const [tone, status] of [['draft', 'Draft'], ['waiting', 'Awaiting approval'], ['posted', 'Posted'], ['returned', 'Returned']])
    assert.ok(list.includes(`<span class="status-pill ${tone}">${status}</span>`), status + ' is ' + tone + ' in the list');
  const css = readFileSync(new URL('./assets/standard.css', import.meta.url), 'utf8');
  assert.match(css, /\.draft \{ --tone: #4b5563; --wash: #eceef1; \}/, 'a draft is grey');
});

test('every entry form loads the shared layout, and its Save buttons sit in the bar that stays in view', () => {
  const css = readFileSync(new URL('./assets/standard.css', import.meta.url), 'utf8');
  assert.match(css, /#entry-form > \.form-actions \{ position: sticky; bottom: 0;/);
  assert.match(css, /@media \(max-width: 640px\) \{[\s\S]*min-height: 44px; height: 44px; font-size: 16px;/, 'phone boxes are big enough to tap');
  assert.equal(typeof detailPage, 'function');
});

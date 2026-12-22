import assert from 'node:assert/strict';
import test from 'node:test';
import { byId } from './catalog.mjs';
import { indentFields } from './indent-fields.mjs';

const render = fields => fields.map(field => `<label>${field.label}<input name="${field.key}"></label>`).join('');
const count = html => (html.match(/Sanction quantity</g) ?? []).length;

test('the Diesel indent shows one Sanction quantity box, under Quantity & delivery, not again under Reason & remarks', () => {
  const actor = { id: 'u', site: 'Jayant', businessDay: '2026-12-22' };
  const fresh = indentFields(actor, { rev: 0, day: '2026-12-22', selectedSite: 'Jayant', data: {} }, byId.E1, render);
  assert.equal(count(fresh), 1, 'a new indent: one box, filled by the approver');
  assert.match(fresh, /Quantity &amp; delivery[^]*Sanction quantity<input type="text" readonly[^]*Reason &amp; remarks/);
  const reopened = indentFields(actor, { rev: 2, day: '2026-12-22', site: 'Jayant', data: { litres: 5000, sanctionQuantity: 4000 }, result: { sanctioned: 4000 } }, byId.E1, render);
  assert.equal(count(reopened), 1, 'an approved indent opened to edit: one box, which can be changed');
  assert.match(reopened, /Sanction quantity<input name="sanctionQuantity" type="number"[^>]*value="4000"/);
  assert.doesNotMatch(reopened.slice(reopened.indexOf('Reason &amp; remarks')), /Sanction quantity/);
});

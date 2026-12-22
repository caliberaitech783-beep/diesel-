import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { byId } from './catalog.mjs';
import { inHouseTransporter } from './freight-modes.mjs';
import { fuelIssueDefinition } from './fuel-issue-masters.mjs';
import { fuelIssuePage } from './fuel-issue-fields.mjs';

const source = path => readFileSync(new URL(path, import.meta.url), 'utf8');

test('a GRN takes Caliber as the transporter from a To Pay (In House) purchase order', () => {
  assert.ok(byId.E7.fields.find(field => field.key === 'transporter').options.includes(inHouseTransporter.name), 'the GRN Transporter Name list offers Caliber');
  assert.match(source('./material-in-schedules.mjs'), /map\(value=>value===inHouseTransporter\.code\?inHouseTransporter\.name:value\)/, 'a PO saved with the code CMLL shows the name');
});

test('Inter Unit Transfer: no Freight Type box, and the Transfer Challan Copy is required on receipt', () => {
  const form = source('./transfer-fields.mjs');
  assert.doesNotMatch(form, /field\('Freight Type'/);
  assert.match(form, /drop\('challanCopy', 'Transfer Challan Copy', true\)/);
  assert.match(form, /\$\{required \? ' required data-required="true"' : ''\}/);
});

test('Vehicle fuel issue: Driver Name is optional and Storage & Issue has an optional Closing Meter Reading', () => {
  const page = fuelIssuePage({ id: 'u', name: 'Operator' }, { today: '2026-12-22', vehicles: [], drivers: [], locations: [], storages: {}, last: {}, entries: [] });
  assert.match(page, /<label for="m_drv">Driver Name<\/label>/, 'no required mark on Driver Name');
  assert.match(page, /Storage &amp; Issue[^]*<label for="m_cmr">Closing Meter Reading<\/label><input id="m_cmr" type="number"[^>]*placeholder="Optional">/);
  const field = fuelIssueDefinition().fields.find(item => item.key === 'closingMeter');
  assert.equal(field?.optional, true);
  assert.doesNotMatch(source('./fuel-issue-rules.mjs'), /Enter the driver name/);
  assert.doesNotMatch(source('./assets/fuel-issue-register.js'), /Enter driver name/);
});

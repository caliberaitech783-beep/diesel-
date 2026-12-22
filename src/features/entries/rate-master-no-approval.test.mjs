import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { accountVendors } from './account-vendors.mjs';
import { dieselRateRows } from './diesel-rates.mjs';
import { pickRate, ratesFor } from './assets/purchase-order-rates.js';

const source = path => readFileSync(new URL(path, import.meta.url), 'utf8');

test('a saved Rate Master rate is used by the purchase order at once, also one that was waiting for an OTP', () => {
  const vendor = accountVendors[0].name;
  const rate = (landed, from, to = '') => ({ Supplier: vendor, Location: 'CMPL Madhya Pradesh', Depot: 'Hazira', 'Effective from': from, 'Effective to': to, 'Landed Rate (₹/Ltr)': landed });
  // The new rate closed the earlier one the day before it starts, and was still waiting when the OTP was taken away.
  const records = [{ id: 'a', revision: 2, status: 'pending', values: rate('137', '2026-12-01', '2026-12-21') },
    { id: 'b', revision: 1, status: 'pending', values: rate('140', '2026-12-22'), rateApproval: { status: 'waiting', fallback: null } }];
  const on = day => ratesFor(pickRate(dieselRateRows(records), { supplier: vendor, location: 'CMPL Madhya Pradesh', depot: 'Hazira', day }).rate)?.netRate;
  assert.deepEqual([on('2026-12-21'), on('2026-12-22')], [137, 140]);
  const routes = source('../sign-in/routes.mjs');
  assert.match(routes, /readDieselRates:itemSubmissions\?profile=>itemSubmissions\.list\(/, 'the order reads the saved rates as they are');
  assert.doesNotMatch(routes + source('../masters/item-submission-routes.mjs') + source('../masters/records-page.mjs') + source('./entry-shell.mjs'), /rateApproval|onRateSaved|rate-approv/);
});

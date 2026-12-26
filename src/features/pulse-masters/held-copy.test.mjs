import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import { openDieselDatabase } from '../../data/database.mjs';
import { registerPulseMasters } from './pulse-master-routes.mjs';
import { createPulseMasterStore } from './pulse-master-store.mjs';
import { _setBreakdowns, recentBreakdowns, setBreakdownReader } from '../entries/vehicle-breakdowns.mjs';

test('an entry form takes the masters Diesel holds at once and never waits for a slow Pulse', async t => {
  const db = openDieselDatabase(':memory:'); t.after(() => db.close());
  let now = Date.parse('2026-12-26T06:00:00Z'), calls = 0;
  const masters = registerPulseMasters(express(), { db, now: () => now, getAccess: async () => null, startSignIn() {}, fetchMasters: () => { calls++; return new Promise(() => {}); } });
  createPulseMasterStore(db).replace({ site: [], region: [], equipment: [], employee: [{ empId: 'E1', name: 'ASHA', site: 'Majri OC' }], driver: [] }, new Date(now).toISOString());
  const names = async () => (await masters.held('employee', { grant: 'g', sites: [] })).records.map(row => row.name);
  now += 4 * 60_000; assert.deepEqual(await names(), ['ASHA']); assert.equal(calls, 0, 'a copy of the last five minutes is not fetched again');
  now += 60 * 60_000; assert.deepEqual(await names(), ['ASHA'], 'an old copy still answers at once'); await names(); assert.equal(calls, 1, 'one fetch behind the pages');
});

test('the fuel form does not wait for breakdowns it read a moment ago', async t => {
  setBreakdownReader(() => new Promise(() => {})); t.after(() => setBreakdownReader(null));
  _setBreakdowns([{ door: 'V1' }]);
  assert.deepEqual(await recentBreakdowns(), [{ door: 'V1' }]);
});

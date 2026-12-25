import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { openDieselDatabase } from '../../data/database.mjs';
import { createEntryStore } from './entry-store.mjs';
import { businessDay, dayBefore } from './entry-rules.mjs';
import { roleKey } from './review-masters.mjs';
import { nextReadings } from './fuel-issue-masters.mjs';

const d25 = businessDay(), d24 = dayBefore(d25), d23 = dayBefore(d25, 2);
const op = { site: 'Jayant', profile: roleKey('Bowser operator'), id: 'Jayant-' + roleKey('Bowser operator') };
function setup(t) {
  const db = openDieselDatabase(':memory:'); t.after(() => db.close());
  const store = createEntryStore(db);
  db.prepare('INSERT INTO entry_review_docs VALUES(?,?)').run('grn', JSON.stringify({ id: 'grn', type: 'E7', site: 'Jayant', status: 'Posted', number: 'CMLL/GRN/JOC/26-27/00001', day: d23, created: d23 + 'T00:00:00.000Z', rev: 1,
    data: { receivingSite: 'Jayant OC', storage: [{ storage: 'B13', litres: 9000 }] }, result: { landedRate: 95 } }));
  const saved = id => JSON.parse(db.prepare('SELECT document FROM entry_review_docs WHERE id=?').get(id).document);
  const save = (day, data, id = randomUUID()) => { const old = store.whereIs(id) ? saved(id) : null;
    return store.write(id, op, { type: 'E11', action: 'Submit', rev: old?.rev ?? 0, day, ...(old ? { reopen: true } : {}),
      data: { source: 'Manual Entry', location: 'Jayant OC', shift: 'Morning', vehicle: 'HP14', storage: 'B13', litres: 50, ...data } }).id; };
  return { store, saved, save };
}

test('correcting an older reading works out the next fill again', t => {
  const { saved, save, store } = setup(t);
  save(d23, { kmr: 1000 });
  const wrong = save(d24, { kmr: 1900 }), next = save(d25, { kmr: 2000 });
  assert.deepEqual([saved(next).result.runKm, saved(next).result.kmPerLitre], [100, 2]);
  save(d24, { kmr: 1500 }, wrong);
  assert.deepEqual([saved(wrong).result.runKm, saved(next).result.lastKmr, saved(next).result.runKm, saved(next).result.kmPerLitre], [500, 1500, 500, 10]);
  assert.equal(saved(next).status, 'Posted'); assert.ok(saved(next).result.voucher, 'its voucher stays');
  assert.equal(saved(next).result.value, 50 * 95);
  // Moved to another vehicle, or deleted: the next fill runs from the one before.
  save(d24, { kmr: 1500, vehicle: 'HP15' }, wrong);
  assert.equal(saved(next).result.runKm, 1000);
  save(d24, { kmr: 1500 }, wrong); assert.equal(saved(next).result.runKm, 500);
  store.remove(wrong, op, { admin: true });
  assert.equal(saved(next).result.runKm, 1000);
});

test('an entry for an older date is checked against the readings before and after that date', t => {
  const { saved, save } = setup(t);
  save(d23, { kmr: 1000, hmr: 10 }); const next = save(d25, { kmr: 2000, hmr: 30 });
  assert.throws(() => save(d24, { kmr: 2000 }), /KMR 2,000 of HP14 must be below its next KMR 2,000, recorded on \d\d-\d\d-\d{4} in .*correct it first/);
  assert.throws(() => save(d24, { hmr: 31 }), /HMR 31 of HP14 must be below its next HMR 30/);
  assert.throws(() => save(d24, { kmr: 900 }), /must be above its last closing KMR 1,000/);
  save(d24, { kmr: 1600 });
  assert.deepEqual([saved(next).result.runKm, saved(next).result.runHr], [400, 20], 'an older entry added later counts too');
});

test('a next reading accepted with a reason does not limit an older one', t => {
  const { save } = setup(t);
  save(d23, { kmr: 1000 }); save(d25, { kmr: 5, override: 'Meter replaced' });
  save(d24, { kmr: 1200 });
  const rows = [{ day: d25, created: '2', data: { vehicle: 'HP-14', kmr: 5, override: 'Meter replaced' } }, { day: d24, created: '1', data: { vehicle: 'HP14', hmr: 7 } }];
  assert.deepEqual(nextReadings(rows), { HP14: { hmr: 7, hmrAt: d24, kmr: 5, kmrAt: d25, kmrOv: true } });
});

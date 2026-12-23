import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { createInventoryOpenings, openingFigures, OpeningError } from './inventory-opening.mjs';
import { transferStock, useOpenings } from './transfer-stock.mjs';

const storages = [{ code: 'T1', name: 'Main tank', loc: 'CMPL Nagpur', site: 'cmpl nagpur' }, { code: 'B12', name: '', loc: 'CMPL Nagpur', site: 'cmpl nagpur' }];
const context = (first = {}) => ({ storages, today: '2026-12-19', firstMove: (site, storage) => first[storage] });

test('opening figures: amount is quantity × rate, a typed amount gives the rate, KL counts in litres', () => {
  assert.deepEqual(openingFigures({ quantity: '10000', unit: 'L', rate: '92.28703' }), { quantity: 10000, unit: 'L', rate: 92.28703, amount: 922870.3, litres: 10000, rateLitre: 92.28703 });
  assert.equal(openingFigures({ quantity: '2', rate: '', amount: '185000' }).rate, 92500);
  const kl = openingFigures({ quantity: '12.5', unit: 'KL', rate: '92000' });
  assert.deepEqual([kl.litres, kl.amount, kl.rateLitre], [12500, 1150000, 92]);
  assert.equal(openingFigures({ quantity: '0', rate: '90' }), null);
});

test('one opening per storage location, saved without approval, editable, and the oldest lot in the stock book', () => {
  const openings = createInventoryOpenings(new DatabaseSync(':memory:'));
  const actor = { name: 'SUYOG SUBHASH PATIL' };
  openings.save([{ location: 'CMPL Nagpur', storage: 't1', date: '2026-12-01', quantity: '10,000', unit: 'L', rate: '90' }], actor, context());
  assert.equal(openings.list().length, 1);
  assert.equal(openings.list()[0].storage, 'T1');
  // Saving the same storage again replaces its opening.
  openings.save([{ location: 'CMPL Nagpur', storage: 'T1', date: '2026-12-01', quantity: '12000', unit: 'L', rate: '91.5', remarks: 'dip 06:00' }], actor, context());
  assert.deepEqual(openings.list().map(row => [row.storage, row.litres, row.amount, row.updatedBy]), [['T1', 12000, 1098000, 'SUYOG SUBHASH PATIL']]);
  assert.throws(() => openings.save([{ location: 'CMPL Nagpur', storage: 'B12', date: '2026-12-01', quantity: '5', rate: '90' }, { location: 'CMPL Nagpur', storage: 'b12', date: '2026-12-01', quantity: '6', rate: '90' }], actor, context()), /appears twice/);
  assert.throws(() => openings.save([{ location: 'CMPL Nagpur', storage: 'X9', date: '2026-12-01', quantity: '5', rate: '90' }], actor, context()), /not an active storage location/);
  assert.throws(() => openings.save([{ location: 'CMPL Nagpur', storage: 'B12', date: '2026-12-01', quantity: '5', rate: '' }], actor, context()), /rate or the amount/);
  assert.throws(() => openings.save([{ location: 'CMPL Nagpur', storage: 'B12', date: '2026-12-10', quantity: '5', rate: '90' }], actor, context({ B12: '2026-12-05' })), OpeningError);
  useOpenings(openings.list);
  const log = [], stock = transferStock([], { log });
  assert.deepEqual(stock['cmpl nagpur'].T1.map(lot => [lot.ref, lot.qty, lot.rate]), [['Opening', 12000, 91.5]]);
  assert.equal(log[0].type, 'Opening');
  openings.remove('cmpl nagpur', 'T1', actor);
  assert.equal(openings.list().length, 0);
  useOpenings(() => []);
});

test('Entered by is the person signed in, never the shared site role code', () => {
  const db = new DatabaseSync(':memory:'), openings = createInventoryOpenings(db);
  const row = storage => ({ location: 'CMPL Nagpur', storage, date: '2026-12-01', quantity: '500', unit: 'L', rate: '90' });
  const actor = { id: 'Jayant-entry-11', site: 'Jayant', requestedBy: 'SUYOG SUBHASH PATIL', login: 'suyogpatil' };
  openings.save([row('T1')], actor, context());
  assert.equal(openings.list()[0].createdBy, 'SUYOG SUBHASH PATIL');
  // A line saved earlier under the code shows no name, and takes the name of the person who saves it again.
  db.prepare('UPDATE inventory_opening SET snapshot=?').run(JSON.stringify({ ...openings.list()[0], createdBy: 'Jayant-entry-11' }));
  openings.save([row('B12')], { id: 'Jayant-entry-11', login: 'praful' }, context());
  const by = () => Object.fromEntries(openings.list().map(item => [item.storage, item.updatedBy || item.createdBy]));
  assert.deepEqual(by(), { T1: '', B12: 'praful' });
  openings.save([row('T1')], actor, context());
  assert.equal(by().T1, 'SUYOG SUBHASH PATIL');
});

test('a second workspace opened later does not take away the openings of the first', async () => {
  const { createEntryStore } = await import('./entry-store.mjs');
  const first = createEntryStore(new DatabaseSync(':memory:'));
  first.openings.save([{ location: 'CMPL Nagpur', storage: 'T1', date: '2026-12-01', quantity: '14000', unit: 'L', rate: '113.5' }], { id: 'x', login: 'praful' }, context());
  const litres = store => store.stockMovements().reduce((sum, move) => sum + move.qty, 0);
  assert.equal(litres(first), 14000);
  const second = createEntryStore(new DatabaseSync(':memory:'));
  assert.equal(litres(second), 0);
  assert.equal(litres(first), 14000, 'the first still counts its own opening');
  second.everyEntry(); const rows = first.everyEntry();
  assert.equal(Object.values(transferStock(rows)).flatMap(place => Object.values(place)).flat().reduce((sum, lot) => sum + lot.qty, 0), 14000, 'pages that work the stock out from its records too');
});

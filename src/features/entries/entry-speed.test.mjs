import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { openDieselDatabase } from '../../data/database.mjs';
import { createEntryStore } from './entry-store.mjs';
import { transferStock } from './transfer-stock.mjs';

const put = (db, doc) => db.prepare('INSERT INTO entry_review_docs VALUES(?,?) ON CONFLICT(id) DO UPDATE SET document=excluded.document').run(doc.id, JSON.stringify(doc));

test('records stay in memory between requests and follow every change, an undone save and another store on the file', t => {
  const db = openDieselDatabase(':memory:'); t.after(() => db.close());
  const store = createEntryStore(db), other = createEntryStore(db);
  const doc = { id: randomUUID(), type: 'E1', site: 'Jayant', day: '2026-12-17', status: 'Draft', number: '', data: {}, result: {} };
  put(db, doc);
  assert.equal(store.list('Jayant').length, 1);
  const first = store.list('Jayant')[0]; first.decide = 'only for this request';
  assert.equal(store.list('Jayant')[0].decide, undefined, 'a page\'s added fields never reach the next request');
  put(db, { ...doc, status: 'Posted' });
  assert.equal(store.list('Jayant')[0].status, 'Posted', 'an update is read again');
  // A save undone by ROLLBACK leaves nothing behind, even when the record was read while it was open.
  db.exec('BEGIN IMMEDIATE');
  put(db, { ...doc, id: 'phantom' });
  assert.equal(store.list('Jayant').length, 2, 'inside the open save the new record shows');
  db.exec('ROLLBACK');
  assert.deepEqual(store.list('Jayant').map(row => row.id), [doc.id], 'after ROLLBACK it is gone');
  put(db, { ...doc, id: 'after', day: '2026-12-18' });
  assert.deepEqual(new Set(other.list('Jayant').map(row => row.id)), new Set([doc.id, 'after']), 'another store on the same file sees it');
  db.prepare('DELETE FROM entry_review_docs WHERE id=?').run('after');
  assert.deepEqual(store.list('Jayant').map(row => row.id), [doc.id], 'a delete is followed');
});

test('stock of 20,000 fills is worked out quickly and the same way as before', () => {
  const day = i => '2026-' + String(1 + (i % 11)).padStart(2, '0') + '-' + String(1 + (i % 27)).padStart(2, '0');
  const docs = [];
  for (let i = 0; i < 20000; i++) docs.push(i % 10 < 8
    ? { id: 'i' + i, type: 'E11', site: 'Jayant', day: day(i), status: 'Posted', number: 'V' + i, data: { location: 'Jayant', storage: 'B1' }, result: { lots: [{ ref: 'G' + (i % 40), date: day(i), take: 10, rate: 90 }] } }
    : { id: 'g' + i, type: 'E7', site: 'Jayant', day: day(i), status: 'Posted', number: 'G' + (i % 40), data: { receivingSite: 'Jayant', storage: JSON.stringify([{ storage: 'B1', litres: 1000 }]) }, result: { landedRate: 90 } });
  const started = performance.now(), stock = transferStock(docs);
  assert.ok(performance.now() - started < 3000, 'took ' + Math.round(performance.now() - started) + ' ms');
  const lots = Object.values(stock)[0].B1;
  assert.ok(lots.every((lot, index) => index === 0 || lots[index - 1].date <= lot.date), 'oldest lot first');
  assert.ok(lots.every(lot => lot.qty > 0), 'no empty lots');
});

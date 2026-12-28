import assert from 'node:assert/strict';
import test from 'node:test';
import { transferStock } from './transfer-stock.mjs';

test('internal transfer: each tanker gets exactly the litres typed, and what comes in equals what went out', () => {
  const grn = (id, litres, day) => ({ id, type: 'E7', site: 'Jayant', status: 'Posted', day, created: day + 'T01:00:00.000Z', number: 'CMLL/E7/JOC/26-27/' + id, data: { storage: [{ storage: 'DCS2', litres }] }, result: { landedRate: id === 'a' ? 117.68 : 117.75 } });
  const lots = [['a', 3355.95, 117.68], ['b', 35000, 117.75], ['c', 15644.05, 117.75]].map(([id, take, rate]) => ({ ref: 'CMLL/E7/JOC/26-27/' + id, date: '2026-12-2' + (id === 'a' ? 5 : 6), rate, take }));
  const move = { id: 't', type: 'E20', site: 'Jayant', status: 'Posted', day: '2026-12-27', created: '2026-12-27T02:00:00.000Z', number: 'CMLL/E20/JOC/26-27/1',
    data: { place: 'Jayant', fromStorage: 'DCS2', transfers: [{ to: 'T5', litres: 16000 }, { to: 'T11', litres: 18000 }, { to: 'T42', litres: 20000 }] }, result: { litres: 54000, lots } };
  const log = [];
  transferStock([grn('a', 3355.95, '2026-12-25'), grn('b', 35000, '2026-12-26'), grn('c', 15644.05, '2026-12-26'), move], { log });
  const of = (type, storage) => log.filter(row => row.type === type && (!storage || row.storage === storage));
  const sum = (rows, key) => Math.round(rows.reduce((total, row) => total + row[key], 0) * 10000) / 10000;
  assert.deepEqual(['T5', 'T11', 'T42'].map(storage => sum(of('Internal Transfer In', storage), 'qty')), [16000, 18000, 20000]);
  assert.equal(sum(of('Internal Transfer In'), 'qty'), -sum(of('Internal Transfer Out'), 'qty'));
  assert.equal(sum(of('Internal Transfer In'), 'value'), -sum(of('Internal Transfer Out'), 'value'));
});

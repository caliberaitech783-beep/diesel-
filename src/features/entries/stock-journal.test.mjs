import assert from 'node:assert/strict';
import test from 'node:test';
import { stockJournalRule } from './site-transfer.mjs';
import { transferStock, lotsAt, available } from './transfer-stock.mjs';
import { stockJournalFields } from './stock-journal-fields.mjs';
import { byId } from './catalog.mjs';
import { categories } from './workspace-map.mjs';

const grn = { id: 'g1', type: 'E7', status: 'Posted', day: '2026-12-01', created: '2026-12-01T05:00:00Z', number: 'CMLL/GRN/JOC/26-27/00001',
  data: { receivingSite: 'Jayant OC', storage: JSON.stringify([{ storage: 'T11', litres: 1000 }]) }, result: { landedRate: 98 } };
const journal = (data, result) => ({ id: 'j1', type: 'E22', status: 'Posted', day: '2026-12-05', created: '2026-12-05T05:00:00Z', number: 'CMLL/SJN/JOC/26-27/00001', data, result });

test('a Stock Journal Increase adds the excess at the typed rate', () => {
  const d = { location: 'Jayant OC', adjustment: 'Increase', litres: 50, rate: 97.5, allocations: [{ storage: 'T11', litres: 30 }, { storage: 'B15', litres: 20 }] };
  const result = stockJournalRule(d, { all: [grn], doc: { id: 'j1' } });
  assert.equal(result.amount, 4875);
  const stock = transferStock([grn, journal(d, result)]);
  assert.equal(available(lotsAt(stock, 'Jayant OC', 'T11')), 1030);
  assert.equal(available(lotsAt(stock, 'Jayant OC', 'B15')), 20);
});

test('a Stock Journal Decrease takes the shortage out at the stock rate and never more than is there', () => {
  const d = { location: 'Jayant OC', adjustment: 'Decrease', litres: 40, allocations: [{ storage: 'T11', litres: 40 }] };
  const result = stockJournalRule(d, { all: [grn], doc: { id: 'j1' } });
  assert.deepEqual([result.rate, result.amount], [98, 3920]);
  assert.equal(available(lotsAt(transferStock([grn, journal(d, result)]), 'Jayant OC', 'T11')), 960);
  assert.throws(() => stockJournalRule({ ...d, litres: 1200, allocations: [{ storage: 'T11', litres: 1200 }] }, { all: [grn], doc: { id: 'j1' } }), /Not enough stock in T11/);
  assert.throws(() => stockJournalRule({ ...d, litres: 50 }, { all: [grn], doc: { id: 'j1' } }), /add up to 40 L but the Diesel Qty is 50 L/);
  assert.throws(() => stockJournalRule({ location: 'Jayant OC', adjustment: 'Increase', litres: 5, allocations: [{ storage: 'T11', litres: 5 }] }, { all: [], doc: { id: 'j1' } }), /Enter the Rate/);
});

test('Stock Journal sits in Stock Storage Management and opens on the template layout', () => {
  assert.equal(byId.E22.name, 'Stock Journal');
  assert.ok(categories.find(group => group.id === 'stock').types.includes('E22'));
  const html = stockJournalFields({ site: 'Jayant', transferStock: {} }, { type: 'E22', day: '2026-12-10', data: {}, result: {} }, byId.E22, [], { editable: true });
  for (const part of ['Journal Details', 'Stock Adjustment', 'Increase Stock', 'Decrease Stock', 'Diesel Qty (L)', 'Rate (Rs./L)', 'Amount (Rs.)', 'Storage Location', 'name="allocations"', 'name="adjustment" value="Increase"'])
    assert.ok(html.includes(part), part);
});

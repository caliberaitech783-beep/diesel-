import assert from 'node:assert/strict';
import test from 'node:test';
import { grnKind } from './approval-kinds.mjs';

test('the GRN approval message names the transporter, the vehicle and the shortage or excess', () => {
  const message = (received, more = {}) => grnKind.summary({ type: 'E7', site: 'Sasti', day: '2026-12-30', number: 'CMLL/GRN/SCO/26-27/00019', createdBy: 'Suyog', data: { supplier: 'RELIANCE', transporter: 'SANDEEP GASOLENES', vehicleNo: 'GJ12BY7929' }, result: { received, invoiceLitres: 35000 }, ...more });
  assert.equal(message(34775).caption, ['GRN CMLL/GRN/SCO/26-27/00019', 'Site: Sasti', 'Supplier: RELIANCE', 'Transporter: SANDEEP GASOLENES', 'Vehicle No: GJ12BY7929', 'Dispatched: 35,000 litres', 'Received: 34,775 litres', 'Shortage: 225 litres', 'Saved by: Suyog'].join('\n'));
  assert.match(message(35010.5).caption, /Excess: 10\.5 litres/); assert.match(message(35000).caption, /Shortage \/ Excess: Nil/);
  assert.deepEqual(message(34775).rows.filter(([name]) => ['Transporter', 'Vehicle', 'Shortage'].includes(name)), [['Transporter', 'SANDEEP GASOLENES'], ['Vehicle', 'GJ12BY7929'], ['Shortage', '225 litres']]);
  // An older GRN without these says nothing wrong about them.
  assert.doesNotMatch(message(1000, { data: {}, result: { received: 1000 } }).caption, /Transporter|Vehicle|Shortage|Excess|undefined|NaN/);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { breakdownMessage, breakdownOf, breakdownsNeedingOtp, currentBreakdowns, setBreakdownReader } from './vehicle-breakdowns.mjs';

test('a vehicle under breakdown in BDMS is found by its door or registration number and refused with the reason', async () => {
  const rows = [{ reference: 'BD-1', door: 'B12', reg: 'MH34AB1234', status: 'In progress', site: 'Jayant OC', since: '2026-12-14T03:00:00.000Z' }];
  assert.equal(breakdownOf('b-12', rows)?.reference, 'BD-1', 'door however written');
  assert.equal(breakdownOf('X99', rows, 'MH 34 AB 1234')?.reference, 'BD-1', 'or its registration');
  assert.equal(breakdownOf('B13', rows), undefined);
  assert.equal(breakdownMessage('B12', rows[0]),
    'Fuel not issued: B12 is under breakdown in BDMS since 14-12-2026 (request BD-1, In progress). Fuel can be issued once BDMS releases the vehicle from breakdown.');
  let calls = 0;
  setBreakdownReader(async () => { calls += 1; return rows; });
  assert.deepEqual(await currentBreakdowns(), rows);
  await currentBreakdowns();
  assert.equal(calls, 1, 'read at most once a minute');
  setBreakdownReader(async () => { throw Error('BDMS down'); });
  assert.deepEqual(await currentBreakdowns(), [], 'BDMS out of reach: fuel issue goes on, nothing is refused');
  setBreakdownReader(null);
});

test('only a breakdown open for more than 24 hours needs the OTP, the oldest first', () => {
  const now = Date.parse('2026-12-23T12:00:00Z'), at = since => ({ since });
  const exact = at('2026-12-22T12:00:00.000Z'), over = at('2026-12-22T11:59:59.000Z'), old = at('2026-12-01T00:00:00.000Z'), fresh = at('2026-12-23T11:00:00.000Z'), unknown = at('');
  assert.deepEqual(breakdownsNeedingOtp([fresh, over, exact, old, unknown], now), [unknown, old, over]);
});

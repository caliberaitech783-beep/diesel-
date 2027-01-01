import test from 'node:test';
import assert from 'node:assert/strict';
import { fullAccessLogins } from './full-access.mjs';
import { treasuryRefusal } from '../payment-advice/treasury-people.mjs';
import { mayBulkDelete } from '../entries/bulk-delete.mjs';

test('an administrator never does the Treasury step on a payment advice they made or approved', () => {
  for (const login of ['nareshpittalwar', 'prahladsingh', 'pratikbisen']) {
    assert.ok(fullAccessLogins.includes(login), login);
    const actor = { login: login.toUpperCase(), admin: true };
    for (const status of ['Awaiting Treasury', 'Awaiting payment']) {
      assert.match(treasuryRefusal({ type: 'E3', status, makerLogin: login, result: {} }, actor), /You made this payment advice/);
      assert.match(treasuryRefusal({ type: 'E3', status, makerLogin: 'other', result: { paymentApprovedLogin: login } }, actor), /You approved/);
      assert.equal(treasuryRefusal({ type: 'E3', status, makerLogin: 'other', result: { paymentApprovedLogin: 'someone' } }, actor), '');
    }
    assert.equal(mayBulkDelete(login), false);
  }
});

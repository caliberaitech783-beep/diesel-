import test from 'node:test';
import assert from 'node:assert/strict';
import { validateScalar } from './records-fields.mjs';

test('Expected delivery days on the Depot Master is a whole number from 1 to 30', () => {
  const field = { label: 'Expected delivery days', type: 'number', step: 1, min: 1, max: 30 };
  assert.equal(validateScalar(field, '3'), '3');
  assert.throws(() => validateScalar(field, '0'), /from 1 to 30/);
  assert.throws(() => validateScalar(field, '31'), /from 1 to 30/);
  assert.throws(() => validateScalar(field, '2.5'), /whole number/);
});

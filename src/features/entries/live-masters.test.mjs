import assert from 'node:assert/strict';
import test from 'node:test';
import { setSavedMaster, masterRows, refreshLiveMasters } from './live-masters.mjs';
import { accountVendors, accountVendor } from './account-vendors.mjs';
import { byId } from './catalog.mjs';
import { validateFields } from './entry-rules.mjs';
import { grnStorages } from './grn-fields.mjs';
import { dispatchVehicles } from './dispatch-fields.mjs';

const record = (code, values, status = 'saved') => ({ id: code, code, name: values['A/C Name'] ?? values['Storage Loc. Name'], status, values });

test('an account saved in the Account Master is offered in every form that lists parties, at once', () => {
  const before = accountVendors.length, known = accountVendors[0];
  assert.equal(accountVendor('SHELL INDIA MARKETS PRIVATE LIMITED (DIESEL)'), undefined, 'it is not in the built-in list');
  setSavedMaster('account-master', [
    record('2882', { 'A/C Code': '2882', 'A/C Name': 'SHELL INDIA MARKETS PRIVATE LIMITED (DIESEL)', 'Office Address 1': ['12 Fuel Road'], 'Office City': 'Nagpur', 'Contact No.': '9000000001', Status: 'Active' }),
    record('9001', { 'A/C Code': '9001', 'A/C Name': 'CLOSED PARTY', Status: 'Inactive' }),
    record('9002', { 'A/C Code': '9002', 'A/C Name': 'REMOVED PARTY' }, 'deleted'),
    record(known.code, { 'A/C Code': known.code, 'A/C Name': known.name, 'Contact No.': '9111111111', Status: 'Active' }),
  ]);
  const shell = accountVendor('SHELL INDIA MARKETS PRIVATE LIMITED (DIESEL)');
  assert.deepEqual([shell.code, shell.address, shell.contact], ['2882', '12 Fuel Road, Nagpur', '9000000001']);
  assert.equal(accountVendors.length, before + 1, 'the inactive and the deleted account are not offered, and a saved account replaces its built-in copy');
  assert.equal(accountVendor(known.name).contact, '9111111111', 'what is saved stands over the built-in record');
  for (const [type, key] of [['E2', 'supplier'], ['E4', 'transporter'], ['E7', 'supplier'], ['E7', 'transporter']]) {
    const options = byId[type].fields.find(field => field.key === key).options;
    assert.ok(options.includes(shell.name), type + ' ' + key + ' offers the new account');
    assert.ok(!options.includes('CLOSED PARTY') && !options.includes('REMOVED PARTY'));
  }
  const supplier = byId.E2.fields.find(field => field.key === 'supplier');
  assert.equal(validateFields({ fields: [supplier] }, { supplier: shell.name }).supplier, shell.name, 'a save with the new account is accepted');
  assert.throws(() => validateFields({ fields: [supplier] }, { supplier: 'CLOSED PARTY' }), /Choose a listed Supplier/);
  setSavedMaster('account-master', []);
  assert.equal(accountVendors.length, before);
});

test('a storage location saved in the Storage Location Master is offered for its site, and its bowser number on the Delivery Schedule', () => {
  assert.ok(!grnStorages('Jayant').some(place => place.code === 'JNEW'));
  setSavedMaster('storage-location-master', [{ id: 'JNEW', code: 'JNEW', name: 'JAYANT NEW BOWSER', status: 'saved',
    values: { 'Storage Loc Code': 'JNEW', 'Storage Loc. Name': 'JAYANT NEW BOWSER', Location: 'JAYANT OC', 'Bowser registration No.': 'mh40zz1234', Status: 'Active' } }]);
  assert.ok(grnStorages('Jayant').some(place => place.code === 'JNEW' && place.name === 'JAYANT NEW BOWSER'));
  assert.ok(!grnStorages('Sasti').some(place => place.code === 'JNEW'), 'only at its own site');
  assert.ok(dispatchVehicles().includes('MH40ZZ1234'));
  setSavedMaster('storage-location-master', []);
  assert.ok(masterRows('storage-location-master').length > 0);
});

test('the saved masters are read again before a form opens, but not on every request', async () => {
  let reads = 0;
  const read = async slug => { reads += 1; return slug === 'account-master' ? [record('7001', { 'A/C Code': '7001', 'A/C Name': 'FRESH PARTY', Status: 'Active' })] : []; };
  await refreshLiveMasters(read, { now: 1e12 });
  assert.equal(reads, 3, 'the three live masters are read');
  assert.ok(accountVendor('FRESH PARTY'));
  await refreshLiveMasters(read, { now: 1e12 + 3000 });
  assert.equal(reads, 3, 'a second page moments later reuses what was read');
  await refreshLiveMasters(async () => { throw Error('storage unavailable'); }, { now: 1e12 + 60_000 });
  assert.ok(accountVendor('FRESH PARTY'), 'a failed read keeps the last list');
  setSavedMaster('account-master', []);
});

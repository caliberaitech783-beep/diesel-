import assert from 'node:assert/strict';
import test from 'node:test';
import { looksLikeId, personById } from './assets/driver-ids.js';
import { peopleById, checkFuelIssue, fuelStorages } from './fuel-issue-masters.mjs';

const drivers = [{ empId: 'CMPL12740', name: 'WRONG PERSON' }, { empId: 'CMPL1274', name: 'RAMESH KUMAR' }, { empId: '', name: 'NO ID' }, { empId: 'CMPL55', name: 'A' }, { empId: 'CMLL55', name: 'B' }];
const people = peopleById(drivers, [{ empId: 'CMPL1274', name: 'OLD SPELLING' }, { empId: 'CMLL777', name: 'OFFICE MAN' }]);

test('an employee ID finds its person, however it is typed; a doubtful one finds no one', () => {
  for (const typed of ['CMPL1274', 'cmpl 1274', 'CMPL-1274', '1274']) assert.deepEqual(personById(people, typed), { id: 'CMPL1274', name: 'RAMESH KUMAR' }, typed);
  assert.equal(personById(people, 'CMLL777').name, 'OFFICE MAN');
  assert.equal(personById(people, '55'), null, 'two people have this number');
  assert.equal(personById(people, 'CMLL1274').name, 'RAMESH KUMAR', 'HR writes CMPL and CMLL for one employee number');
  assert.equal(personById(people, 'CMPL777').name, 'OFFICE MAN');
  assert.equal(personById([['CMPL90', 'Asha Devi'], ['CMLL90', 'ASHA DEVI']], '90').name, 'Asha Devi', 'one person under both spellings');
  assert.equal(personById(people, 'CMLL55').name, 'B', 'the exact ID comes first');
  assert.equal(personById(people, 'TF1274'), null, 'other letters are another number');
  for (const typed of ['RAMESH KUMAR', '', 'CMPL9', 'CMPL99999']) assert.equal(personById(people, typed), null, typed);
  assert.ok(!looksLikeId('MOHAN LAL'));
});

test('an ID left in the driver box is saved as the name', () => {
  const vehicles = [{ no: 'VPC39', loc: 'Sasti OC' }], data = { location: 'Sasti OC', storage: fuelStorages('Sasti OC')[0].code, vehicle: 'VPC39' };
  const save = driver => checkFuelIssue({ site: 'Sasti' }, { ...data, driver }, vehicles, [], people).driver;
  assert.equal(save('CMPL1274'), 'RAMESH KUMAR');
  assert.equal(save('MOHAN LAL'), 'MOHAN LAL');
  assert.equal(save('CMPL99999'), 'CMPL99999');
});

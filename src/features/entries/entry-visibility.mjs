import { entryRole } from './review-masters.mjs';

const store = 'Site Store';
const point = 'Point operator';
const bowser = 'Bowser operator';
const inCharge = 'Site In-charge';
const manager = 'Project Manager';
const buyer = 'Procurement Executive';
const procurement = 'Head – Procurement';
const accounts = 'Accounts Executive';
const finance = 'Head – Accounts';
const director = 'Director / CMD';

const roleMatrix = {
  E1: [inCharge, manager, buyer, procurement, director],
  E2: [buyer, procurement, accounts, 'CFO', director],
  E3: [buyer, accounts, finance, 'CFO', 'Treasury'],
  E4: [buyer, procurement, store, inCharge, accounts],
  E5: [store, inCharge],
  E6: [store, point, inCharge, manager],
  E7: [store, inCharge, accounts],
  E8: [accounts, finance, 'CFO'],
  E21: [accounts, finance, 'CFO'],
  E24: [accounts, finance, 'CFO'],
  E23: [accounts, finance, 'CFO'],
  E9: [accounts, finance],
  E10A: [point, inCharge],
  E10B: [store, bowser, inCharge],
  E10C: [bowser, inCharge, accounts],
  E11: [bowser, inCharge, manager],
  E25: [bowser, inCharge, manager, accounts],
  E12: [store, inCharge, manager],
  E13: [accounts, finance],
  E14: [store, inCharge, accounts],
  E15: [store, point, inCharge, manager],
  E16: [store, point, bowser, inCharge, accounts, finance],
  E17: [inCharge, manager, finance, 'CFO'],
  E18: [store, inCharge, buyer, procurement, accounts],
  E19: [store, inCharge, manager],
  E20: [store, point, bowser, inCharge, manager],
  E22: [store, point, bowser, inCharge, manager],
};

export function mayViewEntryType(type, actor) {
  return roleMatrix[type]?.includes(entryRole(actor)) === true;
}

export function mayViewEntry(doc, actor) {
  if (doc.status === 'Draft') return doc.maker === actor.id;
  return doc.maker === actor.id || mayViewEntryType(doc.type, actor)
    || doc.result.approvals?.includes(entryRole(actor)) === true;
}

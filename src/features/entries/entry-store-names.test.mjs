import assert from 'node:assert/strict';
import test from 'node:test';
import { openDieselDatabase } from '../../data/database.mjs';
import { createEntryStore } from './entry-store.mjs';

test('a step saved before names were kept shows its site role, not the role ID', t => {
  const db = openDieselDatabase(':memory:'), store = createEntryStore(db); t.after(() => db.close());
  assert.equal(store.roleName('Sasti-entry-7'), 'CFO · Sasti');
  assert.equal(store.roleName('Pulse'), 'Pulse');
  db.prepare('INSERT INTO entry_review_history(doc,actor,action,stamp,snapshot) VALUES(?,?,?,?,?)').run('d1', 'Sasti-entry-7', 'Approved', '2026-12-15T03:50:00Z', '{}');
  db.prepare('INSERT INTO entry_review_history(doc,actor,action,stamp,snapshot,person) VALUES(?,?,?,?,?,?)').run('d1', 'Sasti-entry-7', 'Approved', '2026-12-16T03:50:00Z', '{}', 'RAHUL PATIL');
  assert.deepEqual(store.history('d1').map(step => step.actor), ['CFO · Sasti', 'RAHUL PATIL']);
});

test('a role ID shared by everyone at a site never lends one person\'s name to another\'s record', t => {
  const db = openDieselDatabase(':memory:'); t.after(() => db.close());
  createEntryStore(db);
  db.prepare('INSERT INTO entry_review_people VALUES(?,?)').run('Jayant-entry-0', 'ADAPA LAKSHMANA RAO');
  db.prepare('INSERT INTO entry_review_docs VALUES(?,?)').run('a', JSON.stringify({ id: 'a', type: 'E3', maker: 'Sasti-entry-7', createdBy: 'SUYOG SUBHASH PATIL', status: 'Posted' }));
  db.prepare('INSERT INTO entry_review_history(doc,actor,action,stamp,snapshot) VALUES(?,?,?,?,?)').run('b', 'Sasti-entry-7', 'Approved', '2026-12-15T03:50:00Z', '{}');
  const store = createEntryStore(db);
  store.rememberName({ id: 'Jayant-entry-0', requestedBy: 'SOMEONE ELSE' });
  assert.equal(store.knownName('Jayant-entry-0'), undefined);
  assert.equal(store.knownName('Jayant-entry-deputy'), undefined);
  assert.equal(store.history('b')[0].actor, 'CFO · Sasti');
  assert.equal(store.entry('a').createdBy, 'SUYOG SUBHASH PATIL', 'a name saved on the record stays');
  store.rememberName({ id: 'ravi.k', requestedBy: 'RAVI KUMAR' });
  assert.equal(store.knownName('ravi.k'), 'RAVI KUMAR', 'a personal account keeps its name');
});

test('fuel issues posted before Consumption vouchers existed get theirs once at start, dated on the issue', t => {
  const db = openDieselDatabase(':memory:'); t.after(() => db.close());
  createEntryStore(db);
  const issue = { id: 'old-issue', type: 'E11', site: 'Jayant', status: 'Posted', number: 'CMLL/VFI/JOC/26-27/00007', day: '2026-12-10', created: '2026-12-10T05:00:00Z', rev: 1,
    data: { source: 'Manual Entry', location: 'Jayant OC', vehicle: 'V-335', storage: 'B13', litres: 50 }, result: { litres: 50, value: 4750, rate: 95 } };
  db.prepare('INSERT INTO entry_review_docs VALUES(?,?)').run(issue.id, JSON.stringify(issue));
  const store = createEntryStore(db);
  const saved = store.everyEntry ? store.everyEntry().find(row => row.id === 'old-issue') : JSON.parse(db.prepare('SELECT document FROM entry_review_docs WHERE id=?').get('old-issue').document);
  assert.ok(saved.result.voucher?.id, 'the issue now has its voucher');
  const voucher = JSON.parse(db.prepare('SELECT document FROM entry_review_docs WHERE id=?').get(saved.result.voucher.id).document);
  assert.deepEqual([voucher.day, voucher.data.voucherType, voucher.data.autoRef, voucher.result.total], ['2026-12-10', 'Consumption', 'CMLL/VFI/JOC/26-27/00007', 4750]);
  createEntryStore(db);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM entry_review_docs WHERE document LIKE '%\"type\":\"E21\"%'").get().n, 1, 'made only once');
});

test('a repeat visit writes nothing; a changed name is written once', t => {
  const db = openDieselDatabase(':memory:'), store = createEntryStore(db); t.after(() => db.close());
  const writes = () => db.prepare('SELECT total_changes() n').get().n;
  store.rememberName({ id: 'ravi.k', requestedBy: 'RAVI KUMAR' });
  const after = writes();
  for (let i = 0; i < 50; i++) store.rememberName({ id: 'ravi.k', requestedBy: 'RAVI KUMAR' });
  assert.equal(writes(), after, 'no database write on repeat visits');
  store.rememberName({ id: 'ravi.k', requestedBy: 'RAVI S KUMAR' });
  assert.equal(store.knownName('ravi.k'), 'RAVI S KUMAR');
});

test('records read once per request stay correct after a save in the same request', t => {
  const db = openDieselDatabase(':memory:'), store = createEntryStore(db); t.after(() => db.close());
  const before = store.everyEntry().length;
  db.prepare('INSERT INTO entry_review_docs VALUES(?,?)').run('new-one', JSON.stringify({ id: 'new-one', type: 'E1', site: 'Jayant', status: 'Draft' }));
  assert.equal(store.everyEntry().length, before + 1, 'a write shows at once, without waiting for the next request');
});

test('an approved PO gets its Delivery \/ Diversion Schedule from Pulse; Update Route diverts it and keeps the history', async t => {
  const db = openDieselDatabase(':memory:'); t.after(() => db.close());
  createEntryStore(db);
  const po = { id: 'po-1', type: 'E2', site: 'Sasti', status: 'Posted', number: 'CMLL/POD/SCO/26-27/00009', day: '2026-12-16', created: '2026-12-16T05:00:00Z', rev: 2,
    data: { location: 'CMPL Nagpur', supplier: 'NAYARA ENERGY LIMITED', item: 'Diesel (HSD BS VI)', litres: 35000, deliveryDate: '2026-12-20', vehicleNo: 'MH34BZ4428', transporter: 'ASHOK ROADWAYS' },
    result: { litres: 35000 } };
  db.prepare('INSERT INTO entry_review_docs VALUES(?,?)').run(po.id, JSON.stringify(po));
  const store = createEntryStore(db);
  const savedPo = store.everyEntry().find(row => row.id === 'po-1');
  const ds = store.everyEntry().find(row => row.id === savedPo.result.schedule.id);
  assert.deepEqual([ds.type, ds.status, ds.createdBy, ds.data.deliveryLocation, ds.data.deliveryDate, ds.result.litres, ds.result.order],
    ['E4', 'Posted', 'System', 'Sasti OC', '2026-12-20', 35000, 'CMLL/POD/SCO/26-27/00009']);
  const routed = store.routeSchedule(ds.id, { id: 'suyog', site: 'Sasti', requestedBy: 'SUYOG SUBHASH PATIL' }, 'Majri OC');
  assert.deepEqual([routed.data.deliveryLocation, routed.result.route.to, routed.result.route.by], ['Majri OC', 'Majri OC', 'SUYOG SUBHASH PATIL']);
  assert.deepEqual(routed.result.routeHistory.map(step => [step.from, step.to]), [['Sasti OC', 'Majri OC']]);
  // A diversion stays within the PO's location: only the other CMPL Nagpur sites are offered, and another location is refused.
  const { diversionSites } = await import('./delivery-schedule-auto.mjs');
  assert.deepEqual(diversionSites(routed), ['Sasti OC', 'Dhoptala OC (2nd)', 'Gauri Pauni OC (2nd)', 'Lalpeth OC']);
  assert.throws(() => store.routeSchedule(ds.id, { id: 'suyog', site: 'Sasti', requestedBy: 'SUYOG SUBHASH PATIL' }, 'Jayant OC'),
    /A diversion stays within the purchase order's location \(CMPL Nagpur\)\. Choose Sasti OC, Dhoptala OC \(2nd\), Gauri Pauni OC \(2nd\) or Lalpeth OC, or send it with an Inter Unit Transfer/);
  assert.throws(() => store.routeSchedule(ds.id, { id: 'suyog', site: 'Sasti', requestedBy: 'SUYOG SUBHASH PATIL' }, 'CMPL Nagpur'), /stays within/);
  createEntryStore(db);
  assert.equal(store.everyEntry().filter(row => row.type === 'E4').length, 1, 'made only once');
});

test('any Procurement Executive of the site may change a Delivery \/ Diversion Schedule; the register names its PO', async t => {
  const db = openDieselDatabase(':memory:'); t.after(() => db.close());
  createEntryStore(db);
  db.prepare('INSERT INTO entry_review_docs VALUES(?,?)').run('po-2', JSON.stringify({ id: 'po-2', type: 'E2', site: 'Sasti', status: 'Posted', number: 'CMLL/POD/SCO/26-27/00010', day: '2026-12-16', rev: 2,
    data: { location: 'CMPL Nagpur', supplier: 'NAYARA ENERGY LIMITED', litres: 1000, deliveryDate: '2026-12-18' }, result: { litres: 1000 } }));
  const store = createEntryStore(db);
  const ds = store.everyEntry().find(row => row.type === 'E4');
  const { roleKey } = await import('./review-masters.mjs');
  const otherBuyer = { id: 'another.buyer', site: 'Sasti', profile: roleKey('Procurement Executive') };
  assert.equal(store.changeRefusal(ds.id, otherBuyer), '', 'another buyer is not refused');
  const { registerPage } = await import('./entry-page.mjs');
  const html = registerPage({ ...otherBuyer, businessDay: '2026-12-16' }, store.list('Sasti'), 'E4');
  assert.match(html, /<th>Purchase Order<\/th>/);
  assert.match(html, /<a href="\/entries\/record\/po-2" title="Open the purchase order">CMLL\/POD\/SCO\/26-27\/00010<\/a>/);
});

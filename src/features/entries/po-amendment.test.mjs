import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { openDieselDatabase } from '../../data/database.mjs';
import { createEntryStore } from './entry-store.mjs';
import { review, roleKey } from './review-masters.mjs';
import { businessDay } from './entry-rules.mjs';
import { byId } from './catalog.mjs';
import { detailPage } from './entry-page.mjs';
import { supplierBillChoices } from './supplier-bills.mjs';
import { createEntriesRouter } from './routes.mjs';
import { documentReferences } from './document-references.mjs';
import { once } from 'node:events';
import express from 'express';

const day = businessDay(), site = 'Jayant', SUP = 'SANDEEP GASOLENES';
const who = role => ({ site, profile: roleKey(role), id: site + '-' + roleKey(role), requestedBy: role, name: role, businessDay: day });
const file = name => [{ name, base64: Buffer.from('%PDF-1.4\n%%EOF').toString('base64') }];
const rateBreakup = JSON.stringify([{ label: 'Basic rate', rate: 80 }, { label: 'Less: Discount on Basic price', rate: 0 }, { label: 'Excise duty', rate: 7.8 }, { label: 'CST', rate: 2.2 }, { label: 'Landed Rate', rate: 90 }]);

function setup(t) {
  const db = openDieselDatabase(':memory:'), store = createEntryStore(db); t.after(() => db.close());
  const approve = doc => { while (doc.status === 'Awaiting approval') { const role = doc.result.approvals[doc.stage]; doc = store.write(doc.id, role === byId[doc.type].maker && doc.maker === who(role).id ? { site, id: site + '-entry-deputy', profile: 'entry-deputy' } : who(role), { action: 'Approve', rev: doc.rev }); } return doc; };
  const indent = store.write(randomUUID(), who('Site In-charge'), { type: 'E1', action: 'Save indent', day, rev: 0, data: { litres: 20000, requiredBy: 0, reason: review.reasons[0] } });
  store.approveIndent(indent.id, { sanctioned: 20000, by: 'Approver' });
  const orderData = { indent: indent.id, type: 'Bulk', supplier: SUP, depot: review.depot, basis: 'Ex-depot', freightBy: 'Outsourced', transporter: SUP, vehicleNo: 'MH34BZ4428', kl: 10, litres: 10000, rateBefore: 90, rateAfter: 90, terms: 'Credit', freightRate: 4.25, rateBreakup };
  const po = approve(store.write(randomUUID(), who('Procurement Executive'), { type: 'E2', action: 'Submit', day, rev: 0, data: orderData }));
  const amend = (data, id = randomUUID()) => store.write(id, who('Procurement Executive'), { type: 'E2', action: 'Submit', day, rev: 0, data: { ...Object.fromEntries(Object.entries(po.data).map(([k, v]) => [k, v && typeof v === 'object' ? JSON.stringify(v) : v])), ...data, amendOf: po.id } });
  return { db, store, approve, po, orderData, amend };
}

test('Amend PO: the amendment goes for approval like an order, then the order takes the amended details, keeping its number and history', t => {
  const { store, approve, po, amend } = setup(t);
  assert.equal(po.status, 'Posted'); assert.equal(po.result.value, 900000);
  assert.throws(() => amend({ kl: 12, litres: 12000 }), /reason for the amendment/);
  let a1 = amend({ kl: 12, litres: 12000, amendReason: 'Bill quantity above the PO' });
  assert.equal(a1.status, 'Awaiting approval');
  assert.equal(a1.number, po.number + '-A1');
  assert.deepEqual([a1.result.amendment.no, a1.result.amendment.before.value, a1.result.value], [1, 900000, 1080000]);
  assert.equal(store.list(site).find(row => row.id === po.id).result.value, 900000, 'the order stands as it was while the amendment awaits approval');
  assert.throws(() => amend({ kl: 11, litres: 11000, amendReason: 'again' }), /awaiting approval\. Approve or return it/);
  a1 = approve(a1);
  assert.equal(a1.status, 'Superseded');
  const order = store.list(site).find(row => row.id === po.id);
  assert.deepEqual([order.status, order.number, order.result.value, order.result.litres, order.amendmentNo, order.data.amendOf], ['Posted', po.number, 1080000, 12000, 1, undefined]);
  assert.deepEqual([order.amendments.length, order.amendments[0].before.result.value, order.amendments[0].after.value, order.amendments[0].reason], [1, 900000, 1080000, 'Bill quantity above the PO']);
  // The indent's balance counts the amended order once: up to the indent's 20 kL, not more.
  assert.throws(() => amend({ kl: 21, litres: 21000, amendReason: 'too much' }), /indent balance/);
  const page = detailPage(who('Procurement Executive'), order, store.list(site), store.history(order.id), null, store.definition('E2', site));
  assert.match(page, /href="\/entries\/new\/E2\?amend=[^"]+"[^>]*>✎ Amend PO/);
  assert.match(page, /Amendments \(1\)[\s\S]*-A1[\s\S]*Bill quantity above the PO/);
  const second = amend({ kl: 15, litres: 15000, amendReason: 'Revised rate' });
  assert.equal(second.number, po.number + '-A2');
});

test('a bill above its purchase order is refused until the order is amended', t => {
  const { store, approve, po, amend } = setup(t);
  const grn = store.write(randomUUID(), who('Site Store'), { type: 'E7', action: 'Submit', rev: 0, day, data: { unloadingSlip: [{ name: 'slip.pdf', base64: Buffer.from('%PDF-1.4\n%%EOF').toString('base64') }], docType: 'Purchase', receivingSite: 'Jayant OC', supplier: SUP, po: po.id, transporter: SUP, vehicleNo: 'MH34BZ4428',
    freightType: 'To Pay (Outsourced)', freightRate: 4.25, refDocNo: 'INV-9', refDocDate: day, receiveDate: day,
    materials: JSON.stringify([{ material: review.item, invoiceQty: 11000, receivedQty: 11000, rate: 90 }]), storage: JSON.stringify([{ storage: 'JCS 1', litres: 11000 }]) } });
  assert.throws(() => amend({ kl: 9, litres: 9000, amendReason: 'less' }), /less than the 11,000 L already received/);
  const bill = () => supplierBillChoices(who('Accounts Executive'), s => store.list(s), { orderOf: store.entry }).bills.find(row => row.grn === grn.id || row.id === grn.id);
  const pending = bill();
  assert.deepEqual([pending.poLimit.value, pending.poLimit.left], [900000, 900000]);
  const pass = p => store.write(randomUUID(), who('Accounts Executive'), { type: 'E8', action: 'Submit', rev: 0, day, data: { grn: grn.id, documentType: 'PURCHASE', location: p.location, party: p.party, bill: p.bill, billDate: p.billDate,
    supplyNature: 'Non-GST supplies', passDate: day, bedRate: p.bedRate, vat: p.vatPercent, tdsNature: 'NO TDS', invoiceFile: file('inv.pdf') } });
  assert.throws(() => pass(pending), /P\.B\. amount ₹ 9,90,000\.00 is more than the purchase order .* allows: ₹ 9,00,000\.00 \(PO amount\), by ₹ 90,000\.00\. Amend the purchase order/);
  approve(amend({ kl: 11, litres: 11000, amendReason: 'Bill for 11 kL' }));
  const after = bill();
  assert.equal(after.poLimit.left, 990000);
  const passed = pass(after);
  assert.equal(passed.status, 'Posted');
  assert.equal(passed.result.pbAmount, 990000, 'the bill equals the amended order to the rupee: VAT % as it is');
  // Opened again, the passed bill is not counted against itself, whether or not its GRN is among the pending bills.
  const [opened] = supplierBillChoices(who('Accounts Executive'), s => store.list(s), { recordId: passed.id, savedGrn: grn.id, orderOf: store.entry }).bills;
  assert.deepEqual([opened.poLimit.billed, opened.poLimit.left], [0, 990000]);
  const page = detailPage({ ...who('Accounts Executive'), supplierBills: { bills: [], drafts: [] }, orderOf: store.entry }, passed, store.list(site), [], null, store.definition('E8', site));
  assert.match(page.replaceAll('&quot;', '"'), /"poLimit":\{"value":990000,"billed":0,"left":990000/);
  // Another bill still sees what this one has used.
  const [other] = supplierBillChoices(who('Accounts Executive'), s => store.list(s), { recordId: 'another', savedGrn: grn.id, orderOf: store.entry }).bills;
  assert.equal(other.poLimit.left, 0);
});

test('Amend PO opens the order form with its details and every field open, naming the order and asking why', async t => {
  const { store, po } = setup(t);
  const blank = store.fresh('E2', who('Procurement Executive'));
  blank.data = { ...po.data, amendOf: po.id, amendReason: '' }; blank.selectedSite = po.site; blank.amending = { id: po.id, number: po.number, no: 1 };
  const page = detailPage(who('Procurement Executive'), blank, store.list(site), [], null, store.definition('E2', site));
  assert.match(page, /Amendment 1[\s\S]*Amending purchase order [^<]*00001/);
  assert.match(page, /<input type="hidden" name="amendOf" value="[^"]+">/);
  assert.match(page, /name="amendReason" data-required="true"/);
  assert.match(page, /value="Submit"|>Submit</, 'saved and sent for approval like an order');
  assert.ok(page.includes('MH34BZ4428'), 'the details are filled in');
  if (process.env.AMEND_SHOT) (await import('node:fs')).writeFileSync(process.env.AMEND_SHOT, page.replace(/(href|src)="\/(entries|theme)\/assets\//g, (m, k, w) => k + '="file:///home/claude/diesel-/src/features/' + w + '/assets/'));
});

test('the PO quick view shows its Basic rate and Landed rate', async t => {
  const { quickView } = await import('./quick-view.mjs');
  const { store, po } = setup(t);
  const facts = Object.fromEntries(quickView(po, store.list(site)).facts);
  assert.deepEqual([facts['Basic rate'], facts['Landed rate']], ['₹ 80.00 / L', '₹ 90.00 / L']);
});

const schedulesOf = (store, po) => store.list(site).filter(row => row.type === 'E4' && row.data.po === po.id);
test('an amended order lists once with its A mark, and its schedule takes the new details', async t => {
  const { db, store, approve, po, amend } = setup(t), before = schedulesOf(store, po); assert.equal(before.length, 1);
  store.routeSchedule(before[0].id, who('Procurement Executive'), 'Dudhichua OC');
  const waiting = amend({ kl: 12, litres: 12000, vehicleNo: 'MH34BZ9999', amendReason: 'New tanker' });
  const app = express(); app.use((req, _res, next) => { req.dieselActor = { ...who('Procurement Executive') }; next(); }); app.use('/entries', createEntriesRouter(db, {}));
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening'); t.after(() => new Promise(done => server.close(done)));
  const list = async () => (await (await fetch('http://127.0.0.1:' + server.address().port + '/entries/type/E2')).text());
  assert.equal((await list()).match(/<tr data-record=/g).length, 2, 'an amendment waiting for approval lists on its own');
  approve(store.entry(waiting.id));
  const page = await list(); assert.equal(page.match(/<tr data-record=/g).length, 1); assert.match(page, /class="po-amended-tag"[^>]*>A1</); assert.match(page, /Total · 1 record /);
  const [after, ...more] = schedulesOf(store, po); assert.equal(more.length, 0);
  assert.deepEqual([after.id, after.number, after.data.litres, after.result.litres, after.data.vehicleNo, after.result.vehicle, after.data.deliveryLocation], [before[0].id, before[0].number, 12000, 12000, 'MH34BZ9999', 'MH34BZ9999', 'Dudhichua OC']);
  assert.equal(store.entry(po.id).result.schedule.id, after.id);
  assert.match(documentReferences(store.entry(waiting.id), store.list(site)), /Delivery \/ Diversion Schedule/);
});

test('orders amended earlier are put right once: a missing schedule is made, one already received stays', t => {
  const { db, store, approve, po, amend } = setup(t), set = (id, edit) => { const doc = store.entry(id); edit(doc); db.prepare('UPDATE entry_review_docs SET document=? WHERE id=?').run(JSON.stringify(doc), id); };
  approve(amend({ kl: 12, litres: 12000, amendReason: 'More' })); const [schedule] = schedulesOf(store, po);
  const again = () => set(po.id, doc => { delete doc.result.scheduleAmendment; delete doc.result.schedule; });
  again(); set(schedule.id, doc => { doc.data.litres = doc.result.litres = 10000; });
  let next = createEntryStore(db); assert.equal(schedulesOf(next, po)[0].result.litres, 12000);
  again(); set(schedule.id, doc => { doc.data.litres = doc.result.litres = 10000; });
  db.prepare('INSERT INTO entry_review_docs VALUES(?,?)').run('gate', JSON.stringify({ id: 'gate', type: 'E18', site, status: 'Posted', number: 'X', day, created: day, maker: 'm', rev: 1, data: { ds: schedule.id }, result: {} }));
  next = createEntryStore(db); assert.equal(schedulesOf(next, po)[0].result.litres, 10000, 'already received');
  db.prepare("DELETE FROM entry_review_docs WHERE id IN ('gate',?)").run(schedule.id); again();
  next = createEntryStore(db); const made = schedulesOf(next, po); assert.equal(made.length, 1); assert.equal(made[0].result.litres, 12000);
  const rev = next.entry(po.id).rev; assert.equal(createEntryStore(db).entry(po.id).rev, rev, 'only once');
});

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { openDieselDatabase } from '../../data/database.mjs';
import { createEntryStore } from './entry-store.mjs';
import { roleKey } from './review-masters.mjs';
import { businessDay } from './entry-rules.mjs';
import { detailPage, registerPage } from './entry-page.mjs';
import { byId } from './catalog.mjs';
import { categories } from './workspace-map.mjs';
import { transferStock, takeLots, lotsAt } from './transfer-stock.mjs';

const day = businessDay();
const store = (site, role = 'Site Store') => ({ site, profile: roleKey(role), id: site + '-' + roleKey(role), employee: { name: 'Store ' + site } });
// A posted GRN that put diesel into a storage location: the lot a transfer draws on.
const grn = (db, site, number, storage, litres, landedRate, on = day) => {
  const doc = { id: randomUUID(), type: 'E7', site, day: on, status: 'Posted', rev: 1, number, created: on + 'T00:00:00Z', data: { storage: [{ storage, litres }] }, result: { landedRate } };
  db.prepare('INSERT INTO entry_review_docs VALUES(?,?)').run(doc.id, JSON.stringify(doc));
};
// Dudhichua asks (From Site) and Jayant is asked (To Site): Jayant gives the diesel from its stock.
const request = { fromSite: 'Dudhichua OC', toSite: 'Jayant OC', item: '19726 · Diesel (HSD BS VI)', litres: 5000, requestedBy: 'Asha Rao' };
const dispatch = { approvedQty: '5000', dispatchDate: day, dispatchEmployee: 'Ravi Kumar', vehicleType: 'DIESEL BOWSER', vehicleNo: 't04', driverName: 'Ram', loadingAt: day + 'T09:30', dispatchStorage: 'JCS 1' };

test('the two transfers sit first under Stock Storage Management', () => {
  assert.deepEqual(categories.find(category => category.id === 'stock').types.slice(0, 2), ['E19', 'E20']);
  assert.equal(byId.E19.name, 'Inter Unit Transfer');
  assert.equal(byId.E20.name, 'Internal Transfer');
});

test('stock is taken from the oldest GRN lot first, at each lot’s own rate', () => {
  const lots = [{ ref: 'GRN/1', date: '2026-11-02', qty: 3200, rate: 91.6 }, { ref: 'GRN/2', date: '2026-11-09', qty: 24000, rate: 92.1 }];
  const taken = takeLots(lots, 5000);
  assert.deepEqual(taken.taken.map(lot => [lot.ref, lot.take]), [['GRN/1', 3200], ['GRN/2', 1800]]);
  assert.equal(taken.value, 458900);
  assert.equal(taken.short, 0);
  assert.equal(takeLots(lots, 30000).short, 2800);
});

test('a Inter Unit Transfer goes from request to dispatch to receipt, moving its GRN lots between the sites', () => {
  const db = openDieselDatabase(':memory:'), entries = createEntryStore(db);
  grn(db, 'Jayant', 'CMLL/GRN/JOC/26-27/00001', 'JCS 1', 3000, 92);
  grn(db, 'Jayant', 'CMLL/GRN/JOC/26-27/00002', 'JCS 1', 9000, 94);
  const asker = store('Dudhichua OC'), sender = store('Jayant'), id = randomUUID();
  assert.throws(() => entries.write(id, asker, { type: 'E19', action: 'Submit', day, rev: 0, data: { ...request, toSite: 'Dudhichua OC' } }), /From Site and To Site are the same \(Dudhichua OC\)/);
  let doc = entries.write(id, asker, { type: 'E19', action: 'Submit', day, rev: 0, data: request });
  assert.equal(doc.status, 'Requested');
  assert.match(doc.number, /^CMLL\/IUT\//);
  assert.ok(entries.list('Jayant').some(row => row.id === id), 'the sending site sees the request');
  assert.ok(!entries.list('Majri OC').some(row => row.id === id), 'a site that is neither end does not');

  assert.throws(() => entries.write(id, sender, { action: 'Dispatch transfer', rev: doc.rev, ...dispatch, approvedQty: '6000' }), /more than the 5,000 L requested/);
  assert.throws(() => entries.write(id, sender, { action: 'Dispatch transfer', rev: doc.rev, ...dispatch, dispatchStorage: 'JCS 2' }), /Not enough stock at JCS 2 \(Jayant OC\): 5,000 L is to be dispatched but 0 L is available/);
  assert.throws(() => entries.write(id, { ...store('Majri OC'), assignments: [{ site: 'Majri OC', profile: roleKey('Site Store') }] }, { action: 'Dispatch transfer', rev: doc.rev, ...dispatch }), /unavailable for this site/);
  assert.throws(() => entries.write(id, sender, { action: 'Post receipt', rev: doc.rev, receivedQty: '5000' }), /is requested, so a receipt cannot be posted now/);
  // The driver's name is optional (owner, 02-01-2027); the vehicle number is not.
  assert.throws(() => entries.write(id, sender, { action: 'Dispatch transfer', rev: doc.rev, ...dispatch, vehicleNo: '' }), /Enter the Vehicle No/);
  assert.match(detailPage({ ...sender, transferStock: entries.transferStock(id) }, doc, entries.list('Jayant'), [], null), /<span>Driver Name<\/span><input name="driverName"/);
  doc = entries.write(id, sender, { action: 'Dispatch transfer', rev: doc.rev, ...dispatch, driverName: ' ' });
  assert.equal(doc.result.dispatch.driver, '');
  assert.doesNotMatch(detailPage({ ...asker, transferStock: entries.transferStock(id) }, doc, entries.list('Dudhichua OC'), [], null), /· Driver/);
  assert.equal(doc.status, 'In transit');
  assert.deepEqual(doc.result.dispatch.lots.map(lot => [lot.ref, lot.take, lot.rate]), [['CMLL/GRN/JOC/26-27/00001', 3000, 92], ['CMLL/GRN/JOC/26-27/00002', 2000, 94]]);
  assert.equal(doc.result.dispatch.value, 464000);
  assert.equal(doc.result.dispatch.vehicleNo, 'T04');
  assert.match(doc.result.dispatch.challanNo, /-TC$/);
  // Branch accounting: the giving site books a Sale voucher, the receiving site's branch Dr and its inventory Cr.
  const out = entries.list('Jayant').find(row => row.type === 'E21');
  assert.equal(doc.result.dispatch.voucher.id, out.id);
  assert.match(out.number, /^CMLL\/VCH\/JOC\//);
  assert.deepEqual([out.status, out.maker, out.data.voucherType, out.data.location], ['Posted', 'Pulse', 'Sale', 'Jayant OC']);
  assert.deepEqual(out.data.lines.map(line => [line.side, line.account, line.amount]), [['Dr', 'CMPL BRANCH OFFICE DUDHICHUA OB', 464000], ['Cr', 'INVENTORY DIESEL', 464000]]);
  assert.match(out.data.narration, /Inter Unit Transfer Out of DIESEL \(HSD BS VI\) to Dudhichua OC · Qty 5000 L @ 92\.80 per LITER/);
  assert.deepEqual([out.createdBy, out.createdByRole], ['Pulse', 'Auto · Inter Unit Transfer']);
  assert.equal(lotsAt(entries.transferStock(), 'Jayant OC', 'JCS 1').reduce((sum, lot) => sum + lot.qty, 0), 7000, 'the sending storage is reduced at dispatch');

  const challanCopy = [{ name: 'challan.pdf', type: 'application/pdf', base64: Buffer.from('%PDF-1.4').toString('base64') }];
  // The Transfer Challan Copy must be attached before the receipt is posted.
  assert.throws(() => entries.write(id, asker, { action: 'Post receipt', rev: doc.rev, receivedQty: '5000', arrivalAt: day + 'T14:00', allocations: JSON.stringify([{ storage: 'T7', litres: 5000 }]) }),
    /^Error: The Inter Unit Transfer CMLL\/IUT\/DOB\/26-27\/00001 was not received: the Transfer Challan Copy is not attached\. Upload it \(PDF, JPG or PNG, up to 5 MB\) under Attachments, then post the receipt\./);
  const receipt = { receivedQty: '4900', arrivalAt: day + 'T14:00', allocations: JSON.stringify([{ storage: 'T7', litres: 4900 }]), challanCopy };
  assert.throws(() => entries.write(id, asker, { action: 'Post receipt', rev: doc.rev, ...receipt }), /differs from the dispatched 5,000 L by 100 L, which is more than 0\.5%\. Choose a Reason Code/);
  assert.throws(() => entries.write(id, asker, { action: 'Post receipt', rev: doc.rev, ...receipt, receiptReason: 'Transit loss', allocations: JSON.stringify([{ storage: 'T7', litres: 4000 }]) }), /Storage Allocation totals 4,000 L but 4,900 L was received/);
  doc = entries.write(id, asker, { action: 'Post receipt', rev: doc.rev, ...receipt, receiptReason: 'Transit loss', chargedTo: 'Transporter' });
  assert.equal(doc.status, 'Posted');
  assert.equal(doc.result.receipt.difference, -100);
  assert.equal(doc.result.receipt.differenceValue, 9400, 'FIFO: the oldest lot arrives whole, so the 100 L short is the newest lot at ₹94');
  assert.equal(doc.result.receipt.amount, 454600);
  // The receiving site books a Journal voucher at the litres received: its inventory Dr, the giving site's branch Cr.
  const into = entries.list('Dudhichua OC').find(row => row.type === 'E21' && row.data.voucherType === 'Journal');
  assert.equal(doc.result.receipt.voucher.id, into.id);
  assert.deepEqual([into.status, into.data.location], ['Posted', 'Dudhichua OC']);
  assert.deepEqual(into.data.lines.map(line => [line.side, line.account, line.amount]), [['Dr', 'INVENTORY DIESEL', 454600], ['Cr', 'CMPL BRANCH OFFICE JAYANT OB', 454600]]);
  const arrived = lotsAt(entries.transferStock(), 'Dudhichua OC', 'T7');
  assert.deepEqual(arrived.map(lot => [lot.ref, lot.qty, lot.rate]), [['CMLL/GRN/JOC/26-27/00001', 3000, 92], ['CMLL/GRN/JOC/26-27/00002', 1900, 94]], 'the lots keep their GRN and rate, and the oldest arrives first');
  assert.throws(() => entries.write(id, asker, { action: 'Post receipt', rev: doc.rev, ...receipt }), /is posted, so a receipt cannot be posted now/);

  const page = detailPage({ ...asker, transferStock: entries.transferStock(id) }, doc, entries.list('Dudhichua OC'), [], null);
  // Double-clicking a document number opens it: the voucher numbers, and the challan and receive numbers (the transfer).
  assert.equal(entries.byNumber(doc.result.dispatch.voucher.number), out.id);
  assert.equal(entries.byNumber(doc.result.receipt.voucher.number.toLowerCase()), into.id);
  assert.equal(entries.byNumber(doc.result.dispatch.challanNo), id);
  assert.equal(entries.byNumber(doc.result.receipt.receiveNo), id);
  assert.equal(entries.byNumber('CMLL/VCH/JOC/26-27/99999'), undefined);
  assert.match(page, /src="\/entries\/assets\/document-links\.js"/, 'every Diesel page carries the double-click script');
  assert.match(page, /<h1>Inter Unit Transfer<\/h1>/);
  assert.match(page, /Shortage · 100\.00 L/);
  assert.match(page, /Sale voucher CMLL\/VCH\/JOC\/[^<]*00001/);
  assert.match(page, /Journal voucher CMLL\/VCH\/DOB\//);
  assert.match(page, /<span class="status-pill posted">Posted<\/span>/);
  assert.match(registerPage(sender, entries.list('Jayant'), 'E19', {}), /CMLL\/IUT\//);
  db.close();
});

test('a request can be rejected by the sending site with a reason, which closes it', () => {
  const db = openDieselDatabase(':memory:'), entries = createEntryStore(db), id = randomUUID();
  let doc = entries.write(id, store('Dudhichua OC'), { type: 'E19', action: 'Submit', day, rev: 0, data: request });
  assert.throws(() => entries.write(id, store('Jayant'), { action: 'Reject request', rev: doc.rev, rejectReason: ' ' }), /Enter the reason the request is rejected/);
  doc = entries.write(id, store('Jayant'), { action: 'Reject request', rev: doc.rev, rejectReason: 'No spare stock this week' });
  assert.equal(doc.status, 'Rejected');
  assert.throws(() => entries.write(id, store('Jayant'), { action: 'Dispatch transfer', rev: doc.rev, ...dispatch }), /is rejected, so it cannot be dispatched now/);
  assert.match(detailPage(store('Dudhichua OC'), doc, [doc], [], null), /No spare stock this week/);
  db.close();
});

test('an Internal Transfer moves stock between storages of one site and is refused beyond what the storage holds', () => {
  const db = openDieselDatabase(':memory:'), entries = createEntryStore(db), actor = store('Jayant');
  grn(db, 'Jayant', 'CMLL/GRN/JOC/26-27/00001', 'JCS 1', 2000, 98.5);
  const data = { place: 'Jayant OC', item: '19726 · Diesel (HSD BS VI)', fromStorage: 'JCS 1', transferredBy: 'Ravi Kumar', transfers: JSON.stringify([{ to: 'B13', litres: 600.5 }, { to: 'B14', litres: 400 }]) };
  assert.throws(() => entries.write(randomUUID(), actor, { type: 'E20', action: 'Submit', day, rev: 0, data: { ...data, transfers: JSON.stringify([{ to: 'B13', litres: 2500 }]) } }), /Not enough stock in JCS 1: 2,500 L is to be transferred but 2,000 L is available/);
  assert.throws(() => entries.write(randomUUID(), actor, { type: 'E20', action: 'Submit', day, rev: 0, data: { ...data, transfers: JSON.stringify([{ to: 'JCS 1', litres: 10 }]) } }), /JCS 1 is also the From bowser \/ tanker/);
  const doc = entries.write(randomUUID(), actor, { type: 'E20', action: 'Submit', day, rev: 0, data });
  assert.equal(doc.status, 'Posted');
  assert.match(doc.number, /^CMLL\/ITR\//);
  assert.equal(doc.result.litres, 1000.5);
  assert.equal(doc.result.value, 98549.25);
  const stock = transferStock(entries.list('Jayant'));
  const held = storage => lotsAt(stock, 'Jayant OC', storage).reduce((sum, lot) => sum + lot.qty, 0);
  assert.deepEqual([held('JCS 1'), held('B13'), held('B14')], [999.5, 600.5, 400]);
  const page = detailPage({ ...actor, transferStock: stock }, doc, entries.list('Jayant'), [], null);
  assert.match(page, /<h1>Internal Transfer<\/h1>/);
  assert.match(page, /CMLL\/GRN\/JOC\/26-27\/00001/);
  db.close();
});

test('an Inter Unit Transfer needs no approval: the giving site and anyone listed for it dispatch it, and each side is told what is waiting for it', async () => {
  const db = openDieselDatabase(':memory:'), listed = { 'Jayant OC': ['anil'] };
  const approverLogins = site => listed[site] ?? [];
  const entries = createEntryStore(db, { approverLogins }), id = randomUUID();
  grn(db, 'Jayant', 'CMLL/GRN/JOC/26-27/00001', 'JCS 1', 9000, 94);
  const asker = { ...store('Dudhichua OC'), login: 'babulal' }, colleague = { ...store('Jayant'), login: 'ravi' };
  // The approver is on the list for Jayant but is working at another site in another role.
  const approver = { ...store('Majri OC', 'Site In-charge'), login: 'anil', assignments: [{ site: 'Majri OC', profile: roleKey('Site In-charge') }] };
  let doc = entries.write(id, asker, { type: 'E19', action: 'Submit', day, rev: 0, data: request });
  assert.deepEqual(entries.transferNotices(approver).map(notice => [notice.kind, notice.id]), [['approve', id]], 'the listed approver is told');
  assert.match(entries.transferNotices(approver)[0].text, /Dudhichua OC asks Jayant OC for 5,000 L/);
  assert.deepEqual(entries.transferNotices(colleague).map(notice => notice.kind), ['approve'], 'a person at the giving site is told too');
  assert.deepEqual(entries.transferNotices(asker), [], 'the requester has nothing to do yet');
  assert.equal(entries.read(id, approver.site, approver).id, id, 'the approver opens it from any site');
  const waiting = detailPage({ ...colleague, approverLogins, transferStock: entries.transferStock(id) }, doc, [doc], [], null);
  assert.match(waiting, /name="approvedQty"/, 'the giving site opens the dispatch boxes without an approval');
  const open = detailPage({ ...approver, approverLogins, transferStock: entries.transferStock(id) }, doc, [doc], [], null);
  assert.match(open, /name="approvedQty"/);
  assert.match(open, /<option value="JCS 1">JCS 1 · JAYANT CAMP STORAGE 1 · 9,000\.00 L<\/option>/, 'the storage list is the giving site’s, with its stock');
  assert.match(open, /<strong>Jayant OC → Dudhichua OC<\/strong>/, 'the route reads the way the diesel travels');

  doc = entries.write(id, approver, { action: 'Dispatch transfer', rev: doc.rev, ...dispatch });
  assert.equal(doc.status, 'In transit');
  assert.deepEqual(entries.transferNotices(approver), [], 'nothing more for the approver');
  assert.deepEqual(entries.transferNotices(asker).map(notice => notice.kind), ['receive'], 'the requester is told the diesel is on its way');
  assert.match(entries.transferNotices(asker)[0].text, /Jayant OC dispatched 5,000 L on vehicle T04/);
  assert.equal(lotsAt(entries.transferStock(), 'Jayant OC', 'JCS 1')[0].qty, 4000, 'the giving site’s stock is reduced');
  doc = entries.write(id, asker, { action: 'Post receipt', rev: doc.rev, receivedQty: '5000', arrivalAt: day + 'T15:00', allocations: JSON.stringify([{ storage: 'T7', litres: 5000 }]),
    challanCopy: [{ name: 'challan.pdf', type: 'application/pdf', base64: Buffer.from('%PDF-1.4').toString('base64') }] });
  assert.equal(doc.status, 'Posted');
  assert.deepEqual(entries.transferNotices(asker), []);
  assert.equal(lotsAt(entries.transferStock(), 'Dudhichua OC', 'T7')[0].qty, 5000, 'the requesting site receives it');

  const second = randomUUID();
  doc = entries.write(second, asker, { type: 'E19', action: 'Submit', day, rev: 0, data: request });
  doc = entries.write(second, approver, { action: 'Reject request', rev: doc.rev, rejectReason: 'No spare stock' });
  assert.deepEqual(entries.transferNotices(asker).map(notice => [notice.kind, notice.text]), [['rejected', 'Jayant OC rejected the request for 5,000 L: No spare stock']]);
  // On My approvals the number is on the left and the detail, with the reason, on the right.
  const { approvalsPage } = await import('./entry-page.mjs');
  const inbox = approvalsPage(asker, [], undefined, entries.transferNotices(asker));
  assert.match(inbox, /<li class="rejected"><a href="\/entries\/record\/[^"]+"><strong>Rejected · CMLL\/IUT\/[^<]+<\/strong><span>Jayant OC rejected the request for 5,000 L: No spare stock<\/span><\/a><\/li>/);
  db.close();
});

test('the administrator’s list says who approves for each site', async () => {
  const { createTransferApprovers, transferApproversPage } = await import('../indent-approval/transfer-approvers.mjs');
  const db = openDieselDatabase(':memory:'), list = createTransferApprovers(db);
  list.add({ name: 'Anil Sahu', pulseLogin: 'Anil', site: 'Jayant OC' }, 'admin', '2026-12-03T00:00:00Z');
  list.add({ name: 'Head Office', pulseLogin: 'ho.store', site: 'All sites' }, 'admin', '2026-12-03T00:00:00Z');
  assert.deepEqual(list.logins('JAYANT OC'), ['ho.store', 'anil']);
  assert.deepEqual(list.logins('Sasti OC'), ['ho.store']);
  assert.throws(() => list.add({ name: 'Anil Sahu', pulseLogin: 'anil', site: 'Jayant OC' }, 'admin', ''), /Anil Sahu is already listed for Jayant OC/);
  assert.throws(() => list.add({ name: 'X', pulseLogin: 'has space', site: 'Jayant OC' }, 'admin', ''), /Pulse username/);
  assert.throws(() => list.add({ name: 'X', pulseLogin: 'x1', site: '' }, 'admin', ''), /Choose the site/);
  const page = transferApproversPage({ name: 'Admin', approvers: list.all(), sites: ['Jayant OC', 'Sasti OC'] });
  assert.match(page, /<h1>Inter Unit Transfer approvers<\/h1>/);
  assert.match(page, /<td>Jayant OC<\/td><td>Anil Sahu<\/td><td>anil<\/td>/);
  list.remove(list.all().find(row => row.pulse_login === 'anil').id);
  assert.deepEqual(list.logins('Jayant OC'), ['ho.store']);
  db.close();
});

test('an Inter Unit Transfer is allowed only between sites under the same GST No.', async () => {
  const { transferGstProblem, siteGst } = await import('./transfer-gst.mjs');
  assert.deepEqual(siteGst('Dudhichua East OC'), { office: 'CMPL Madhya Pradesh', gst: '23AAFCC6938B2ZX' });
  assert.deepEqual(siteGst('Lalpeth OC'), { office: 'CMPL Nagpur', gst: '27AAFCC6938B2ZP' });
  assert.equal(transferGstProblem('Dudhichua OC', 'Jayant OC'), undefined);
  assert.equal(transferGstProblem('Sasti OC', 'Majri OC'), undefined);
  assert.match(transferGstProblem('Sasti OC', 'Jayant OC'), /Sasti OC is under CMPL Nagpur \(GST No\. 27AAFCC6938B2ZP\) and Jayant OC is under CMPL Madhya Pradesh \(GST No\. 23AAFCC6938B2ZX\)\. An Inter Unit Transfer between different GST numbers is not allowed/);
  assert.match(transferGstProblem('Parsa OC', 'Jayant OC'), /Parsa OC is not under an office with a GST No\./);

  const db = openDieselDatabase(':memory:'), entries = createEntryStore(db);
  grn(db, 'Jayant', 'CMLL/GRN/JOC/26-27/00001', 'JCS 1', 9000, 92);
  assert.throws(() => entries.write(randomUUID(), store('Sasti'), { type: 'E19', action: 'Submit', day, rev: 0, data: { ...request, fromSite: 'Sasti OC' } }),
    /Sasti OC is under CMPL Nagpur .* not allowed\. Choose a To Site under CMPL Nagpur/);
  // A request saved before the rule, between two GST numbers, is refused at dispatch and can still be rejected.
  const old = { id: randomUUID(), type: 'E19', site: 'Sasti', day, status: 'Requested', rev: 1, number: 'CMLL/IUT/SCO/26-27/00009', maker: 'Sasti-x', created: day + 'T00:00:00Z',
    data: { ...request, fromSite: 'Sasti OC' }, result: {} };
  db.prepare('INSERT INTO entry_review_docs VALUES(?,?)').run(old.id, JSON.stringify(old));
  assert.throws(() => entries.write(old.id, store('Jayant'), { action: 'Dispatch transfer', rev: 1, ...dispatch }), /was not dispatched\. .*different GST numbers is not allowed.* Reject this request instead\./);
  assert.equal(entries.write(old.id, store('Jayant'), { action: 'Reject request', rev: 1, rejectReason: 'Different GST No.' }).status, 'Rejected');
  assert.ok(!entries.list('Jayant').some(row => row.type === 'E21'), 'no branch voucher is made');
  db.close();
});

test('the request form offers To Sites with their GST No. so the browser can keep to one GST No.', () => {
  const page = detailPage({ ...store('Jayant'), transferStock: {} }, { id: randomUUID(), type: 'E19', site: 'Jayant', day, rev: 0, status: 'Draft', number: '', data: {}, result: {} }, [], [], null);
  assert.match(page, /<option data-gst="23AAFCC6938B2ZX" data-office="CMPL Madhya Pradesh">Dudhichua OC<\/option>/);
  assert.match(page, /<option data-gst="27AAFCC6938B2ZP" data-office="CMPL Nagpur">Sasti OC<\/option>/);
});

test('transfers keep FIFO strictly: a storage must have held the diesel on the date, and receipts take the oldest lots first', async () => {
  const { receivedLots, allocateLots, transferDateProblem } = await import('./transfer-stock.mjs');
  const sent = [{ ref: 'G2', date: '2026-12-05', rate: 94, take: 2000 }, { ref: 'G1', date: '2026-12-01', rate: 92, take: 3000 }];
  assert.deepEqual(receivedLots(sent, 4000).map(lot => [lot.ref, lot.qty]), [['G1', 3000], ['G2', 1000]], 'the oldest lot arrives first');
  assert.deepEqual(receivedLots(sent, 5010).map(lot => [lot.ref, lot.qty]), [['G1', 3000], ['G2', 2010]], 'an excess goes on the newest lot');
  assert.deepEqual(allocateLots(receivedLots(sent, 4000), [{ storage: 'A', litres: 3500 }, { storage: 'B', litres: 500 }]).map(row => [row.storage, row.lot.ref, row.lot.qty]),
    [['A', 'G1', 3000], ['A', 'G2', 500], ['B', 'G2', 500]]);

  const db = openDieselDatabase(':memory:'), entries = createEntryStore(db);
  const yesterday = new Date(Date.parse(day) - 864e5).toISOString().slice(0, 10), before = new Date(Date.parse(day) - 2 * 864e5).toISOString().slice(0, 10);
  grn(db, 'Jayant', 'CMLL/GRN/JOC/26-27/00001', 'JCS 1', 3000, 92, before);
  grn(db, 'Jayant', 'CMLL/GRN/JOC/26-27/00002', 'JCS 1', 9000, 94, day);
  const problem = (when, litres) => transferDateProblem(entries.list('Jayant'), 'Jayant OC', 'JCS 1', when, litres);
  assert.deepEqual([problem(yesterday, 3000), problem(day, 12000)], [undefined, undefined], 'a GRN received later does not stop an earlier transfer');
  assert.match(problem(yesterday, 3000.01), /did not have enough diesel for a transfer dated .*it held 3,000 L on/);
  const id = randomUUID(), asker = store('Dudhichua OC'), sender = store('Jayant');
  let doc = entries.write(id, asker, { type: 'E19', action: 'Submit', day: before, rev: 0, data: request });
  assert.throws(() => entries.write(id, sender, { action: 'Dispatch transfer', rev: doc.rev, ...dispatch, dispatchDate: yesterday }),
    /was not dispatched\. JCS 1 \(Jayant OC\) did not have enough diesel for a transfer dated/);
  doc = entries.write(id, sender, { action: 'Dispatch transfer', rev: doc.rev, ...dispatch });
  assert.deepEqual(doc.result.dispatch.lots.map(lot => [lot.ref, lot.take]), [['CMLL/GRN/JOC/26-27/00001', 3000], ['CMLL/GRN/JOC/26-27/00002', 2000]]);
  db.close();
});

test('an Internal Transfer dated before a later GRN is posted on its own date, and never leaves a later entry without stock', () => {
  const db = openDieselDatabase(':memory:'), entries = createEntryStore(db), back = days => new Date(Date.parse(day) - days * 864e5).toISOString().slice(0, 10);
  grn(db, 'Jayant', 'CMLL/GRN/JOC/26-27/00014', 'JCS 1', 10000, 117.75, back(3));
  grn(db, 'Jayant', 'CMLL/GRN/JOC/26-27/00020', 'JCS 1', 35000, 118, back(1));
  const move = (when, litres) => entries.write(randomUUID(), store('Jayant'), { type: 'E20', action: 'Submit', day: when, rev: 0, data: { place: 'Jayant OC', item: request.item, fromStorage: 'JCS 1', transferredBy: 'Asha', transfers: JSON.stringify([{ to: 'B13', litres }]) } });
  const doc = move(back(2), 7000);
  assert.deepEqual([doc.status, doc.day, doc.result.lots.map(lot => [lot.ref, lot.take, lot.rate])], ['Posted', back(2), [['CMLL/GRN/JOC/26-27/00014', 7000, 117.75]]]);
  const log = []; transferStock(entries.list('Jayant'), { log });
  assert.equal(log.filter(row => row.storage === 'JCS 1' && row.date <= back(2)).reduce((sum, row) => sum + row.qty, 0), 3000);
  assert.throws(() => move(back(2), 3001), /JCS 1 \(Jayant OC\) did not have enough diesel for a transfer dated/);
  assert.equal(move(back(1), 37000).status, 'Posted'); assert.throws(() => move(back(2), 1500), /it held 1,000 L on|Not enough stock/);
  db.close();
});

test('a request between two GST numbers saved before the rule offers only Reject, with the reason', () => {
  const db = openDieselDatabase(':memory:'), entries = createEntryStore(db);
  const old = { id: randomUUID(), type: 'E19', site: 'Jayant', day, status: 'Requested', rev: 1, number: 'CMLL/IUT/JOC/26-27/00010', maker: 'Jayant-x', created: day + 'T00:00:00Z',
    data: { ...request, fromSite: 'Jayant OC', toSite: 'Majri OC', litres: 500 }, result: {} };
  db.prepare('INSERT INTO entry_review_docs VALUES(?,?)').run(old.id, JSON.stringify(old));
  const giver = store('Majri OC');
  const page = detailPage({ ...giver, transferStock: {} }, old, [old], [], null);
  assert.match(page, /This request cannot be approved\.<\/b> Jayant OC is under CMPL Madhya Pradesh/);
  assert.match(page, /name="rejectReason" required maxlength="2000" value="Different GST No\.: Jayant OC \(23AAFCC6938B2ZX\) and Majri OC \(27AAFCC6938B2ZP\)"/);
  assert.doesNotMatch(page, /value="Dispatch transfer"|name="approvedQty"|name="dispatchStorage"/, 'no Approve & Dispatch form or button');
  assert.match(page, /<button class="secondary tr-danger" type="submit" value="Reject request">Reject Request<\/button>/);
  assert.match(entries.transferNotices(giver)[0].text, /different GST numbers, so it cannot be dispatched\. Reject it\./);
  assert.equal(entries.write(old.id, giver, { action: 'Reject request', rev: 1, rejectReason: 'Different GST No.' }).status, 'Rejected');
  db.close();
});

test('the Inter Unit Transfer request names its two sites Requested Site and Receiving Site', () => {
  const db = openDieselDatabase(':memory:'), entries = createEntryStore(db);
  const asker = { site: 'Dudhichua OC', profile: roleKey('Site Store'), id: 'Dudhichua OC-x', name: 'Store' };
  const html = detailPage(asker, entries.fresh('E19', asker), [], [], null);
  assert.match(html, /<label><span>Requested Site<b class="req" aria-hidden="true">\*<\/b><\/span><select name="fromSite"/);
  assert.match(html, /<label><span>Receiving Site<b class="req" aria-hidden="true">\*<\/b><\/span><select name="toSite"/);
  assert.doesNotMatch(html.slice(html.indexOf('Transfer Request')), /<span>(From|To) Site</);
});

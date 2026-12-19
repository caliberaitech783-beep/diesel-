import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { openDieselDatabase } from '../../data/database.mjs';
import { createEntryStore } from '../entries/entry-store.mjs';
import { roleKey, review } from '../entries/review-masters.mjs';
import { businessDay } from '../entries/entry-rules.mjs';
import { toPayPage, toPayRows, startingReferences } from './to-pay.mjs';
import { paymentVoucher, paymentVouchers } from '../entries/bill-vouchers.mjs';
import { bankWarning } from './bank-check.mjs';
import { createPaymentGroups, paidMessage } from './payment-groups.mjs';
import { registerPage } from '../entries/entry-page.mjs';

const day = businessDay(), supplier = review.supplier;
const actor = (role = 'Accounts Executive', site = 'Jayant') => ({ id: site + '-' + roleKey(role), profile: roleKey(role), site, requestedBy: role + ' User', businessDay: day });
function setup(t) {
  const db = openDieselDatabase(':memory:'), store = createEntryStore(db); t.after(() => db.close());
  const put = (type, data, result) => { const doc = { id: randomUUID(), type, site: 'Jayant', day, status: 'Posted', number: type + '-' + randomUUID().slice(0, 8), data, result };
    db.prepare('INSERT INTO entry_review_docs VALUES(?,?)').run(doc.id, JSON.stringify(doc)); return doc; };
  const sources = { listFor: site => store.list(site), dayFor: site => store.dayFor(site), referencesFor: (writer, when) => store.paymentReferences(writer, { day: when }) };
  return { db, store, put, sources };
}

test('To pay lists advance POs and passed bills, leaves Credit POs to their bill, and tags items already in an advice', t => {
  const w = setup(t);
  const advance = w.put('E2', { supplier, terms: 'Advance', rateBreakup: JSON.stringify([{ label: 'Basic rate', rate: 80 }]) }, { value: 100000, vat: 10, litres: 1000 });
  const credit = w.put('E2', { supplier, terms: 'Credit' }, { value: 50000, vat: 10, litres: 500 });
  const receipt = w.put('E7', { po: credit.id }, { supplier, accepted: 498 });
  const bill = w.put('E8', { grn: receipt.id, bill: 'B-77', billDate: day, vat: 10 }, { amount: 40000, supplier });
  const rows = toPayRows(actor(), w.sources);
  const advances = rows.filter(row => row.tab === 'advance'), bills = rows.filter(row => row.tab === 'bills');
  assert.deepEqual(advances.map(row => row.id), [advance.id], 'a Credit PO is paid against its bill, not listed as an advance');
  assert.equal(advances[0].balance, 100000);
  assert.deepEqual(bills.map(row => [row.id, row.bill, row.balance]), [[bill.id, 'B-77', 44000]]);
  const references = w.store.paymentReferences(actor(), { day });
  assert.equal(references.find(row => row.id === advance.id).basic, 80000, 'the basic value is offered as the Basic amount for TDS');
  const html = toPayPage(rows, { tab: 'advance' });
  assert.match(html, /Advance POs to pay<small>1<\/small>/); assert.match(html, /Passed bills to pay<small>1<\/small>/);
  assert.match(html, new RegExp('data-pick aria-label="Pay [^"]+" data-ref="' + advance.id + '" data-kind="Order" data-site="Jayant"'));
  assert.doesNotMatch(html, /style=|onclick/);
  // Once in an advice waiting for approval, the PO cannot be ticked again.
  w.store.write(randomUUID(), actor(), { type: 'E3', action: 'Submit', rev: 0, day, data: { references: [{ reference: advance.id, kind: 'Order', amount: 100000 }], tdsBasic: 80000 } });
  const again = toPayRows(actor(), w.sources).find(row => row.id === advance.id);
  assert.match(again.advice, /\(Awaiting approval\)/);
  assert.match(toPayPage([again]), /In advice/);
  assert.doesNotMatch(toPayPage([again]), /data-pick/);
});

test('a new advice opens only with valid ticked items', () => {
  assert.deepEqual(startingReferences(JSON.stringify([{ reference: 'a1', kind: 'Order', amount: 10.005 }])), [{ reference: 'a1', kind: 'Order', amount: 10.01 }]);
  for (const bad of ['', 'x', '[]', JSON.stringify([{ reference: 'a1', kind: 'Cash', amount: 1 }]), JSON.stringify([{ reference: '<b>', kind: 'Order', amount: 1 }]), JSON.stringify([{ reference: 'a1', kind: 'Order', amount: 0 }])])
    assert.equal(startingReferences(bad), null, bad);
});

test('Treasury confirming the UTR posts the payment voucher and keeps the bank details paid to', t => {
  const w = setup(t);
  const order = w.put('E2', { supplier, terms: 'Advance' }, { value: 1000, vat: 10, litres: 10 });
  let advice = w.store.write(randomUUID(), actor(), { type: 'E3', action: 'Submit', rev: 0, day, data: { references: [{ reference: order.id, kind: 'Order', amount: 1000 }] } });
  while (advice.status === 'Awaiting approval') advice = w.store.write(advice.id, actor(advice.result.approvals[advice.stage]), { action: 'Approve', rev: advice.rev });
  const paid = w.store.write(advice.id, actor('Treasury'), { paymentMode:'RTGS',paymentBank:'SBI NAGPUR CA',bankCharges:0,paymentNotes:'Paid by Treasury',utrEvidence:[{name:'utr.png',base64:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='}],action: 'Confirm UTR', rev: advice.rev, utr: 'SBINR52026121600418873', paymentDate: day, paymentMode: 'RTGS',
    paymentBank: 'SBI NAGPUR CA', bankCharges: '29.5', bankDetails: { accountNo: '0012 3456 7788', ifsc: 'hdfc0000123', bankName: 'HDFC' } });
  assert.equal(paid.result.bankCharges, 29.5);
  assert.deepEqual(paid.result.bankAccount, { bankName: 'HDFC', ifsc: 'HDFC0000123', accountNo: '001234567788' });
  const voucher = w.store.list('Jayant').find(row => row.id === paid.result.paymentVoucher.id);
  assert.equal(voucher.type, 'E21'); assert.equal(voucher.data.voucherType, 'Payment');
  assert.deepEqual(voucher.data.lines.map(line => [line.side, line.account, line.amount]), [['Dr', supplier, paid.result.net], ['Dr', 'BANK CHARGES', 29.5], ['Cr', 'SBI NAGPUR CA', paid.result.net + 29.5]]);
  assert.match(voucher.data.narration, /UTR SBINR52026121600418873/);
  assert.equal(paymentVoucher({ result: { supplier, net: 10 } }), null, 'no bank, no voucher');
  // The next payment warns when the vendor's account changed; the same account gives no warning.
  const docs = w.store.list('Jayant');
  assert.equal(bankWarning(supplier, { accountNo: '001234567788', ifsc: 'HDFC0000123' }, docs), '');
  assert.match(bankWarning(supplier, { accountNo: '999988887777', ifsc: 'SBIN0001' }, docs), /⚠ Bank details changed since the last payment to .*••••7788 · IFSC HDFC0000123 is now account ••••7777 · IFSC SBIN0001\. Confirm the new account/);
  // The purchase order register shows how far each order is paid.
  const register = registerPage(actor(), w.store.list('Jayant').filter(row => row.type === 'E2'), 'E2', {}, w.store.list('Jayant'));
  assert.match(register, /<th>Payment<\/th>/); assert.match(register, /status-pill posted">Paid</);
  // The group message says what was paid and never carries an OTP.
  const message = paidMessage(paid);
  assert.match(message, /✅ Diesel payment done/); assert.match(message, /UTR: SBINR52026121600418873/); assert.doesNotMatch(message, /OTP/);
});

test('payment groups connect by /connect, take a location and are found for it', t => {
  const db = openDieselDatabase(':memory:'); t.after(() => db.close());
  const groups = createPaymentGroups(db);
  groups.connect(-100184, 'Diesel Payments – Majri', '2026-12-16T09:00:00Z');
  assert.deepEqual(groups.forLocation('CMPL Nagpur'), [], 'a group with no location chosen gets nothing');
  groups.place('-100184', 'All locations');
  assert.equal(groups.forLocation('anything').length, 1);
  assert.throws(() => groups.place('-100184', 'Nowhere'), /Choose a location from the list/);
});

test('one advice pays a vendor at two sites: one approval and UTR, one payment voucher at the advice location', t => {
  const w = setup(t);
  const majri = w.put('E2', { supplier, terms: 'Advance' }, { value: 4130011, vat: 10, litres: 35000 });
  const sastiDoc = { id: randomUUID(), type: 'E2', site: 'Sasti', day, status: 'Posted', number: 'E2-sasti', data: { supplier, terms: 'Advance' }, result: { value: 4130011, vat: 10, litres: 35000 } };
  w.db.prepare('INSERT INTO entry_review_docs VALUES(?,?)').run(sastiDoc.id, JSON.stringify(sastiDoc));
  let advice = w.store.write(randomUUID(), actor(), { type: 'E3', action: 'Submit', rev: 0, day, data: { references: [{ reference: majri.id, kind: 'Order', amount: 4130011 }, { reference: sastiDoc.id, kind: 'Order', amount: 4130011 }] } });
  assert.equal(advice.site, 'Jayant'); assert.equal(advice.result.amount, 8260022);
  assert.deepEqual(advice.result.allocations.map(row => row.site), ['Jayant', 'Sasti']);
  // To pay no longer offers the Sasti PO: it sits in the Jayant advice.
  const listed = toPayRows(actor(), w.sources).find(row => row.id === sastiDoc.id);
  assert.match(listed.advice, /Awaiting approval/);
  while (advice.status === 'Awaiting approval') advice = w.store.write(advice.id, actor(advice.result.approvals[advice.stage]), { action: 'Approve', rev: advice.rev });
  const paid = w.store.write(advice.id, actor('Treasury'), { paymentMode:'RTGS',paymentBank:'SBI NAGPUR CA',bankCharges:0,paymentNotes:'Paid by Treasury',utrEvidence:[{name:'utr.png',base64:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='}],action: 'Confirm UTR', rev: advice.rev, utr: 'TWOSITES12345', paymentDate: day, paymentMode: 'RTGS', paymentBank: 'SBI NAGPUR CA', bankCharges: '10' });
  const vouchers = [...w.store.list('Jayant'), ...w.store.list('Sasti')].filter(row => row.type === 'E21' && row.data.paymentAdvice === paid.id && row.data.voucherType === 'Payment');
  assert.equal(vouchers.length, 1, 'one voucher, one number');
  assert.equal(vouchers[0].site, 'Jayant');
  const [voucher] = vouchers;
  const supplierDr = voucher.data.lines.filter(line => line.side === 'Dr' && line.account === supplier).reduce((sum, line) => sum + line.amount, 0);
  assert.equal(Math.round(supplierDr * 100) / 100, Math.round((paid.result.net + Number(paid.result.tds ?? 0)) * 100) / 100, 'the party is debited the gross, split by site');
  const dr = voucher.data.lines.filter(line => line.side === 'Dr').reduce((sum, line) => sum + line.amount, 0), cr = voucher.data.lines.filter(line => line.side === 'Cr').reduce((sum, line) => sum + line.amount, 0);
  assert.equal(Math.round(dr * 100), Math.round(cr * 100), 'balanced');
  assert.ok(/UTR TWOSITES12345/.test(voucher.data.narration) && !/part of one payment|sites/.test(voucher.data.narration));
  assert.equal(voucher.data.lines.find(line => line.account === 'BANK CHARGES').amount, 10);
  assert.equal(paid.result.paymentVouchers, undefined);
});

test('an advice opened from To pay at another site is saved by the person who opened it', async t => {
  const { default: express } = await import('express');
  const { once } = await import('node:events');
  const { createEntriesRouter } = await import('../entries/routes.mjs');
  const w = setup(t);
  const order = w.put('E2', { supplier, terms: 'Advance' }, { value: 1000, vat: 10, litres: 10 });
  const person = { ...actor('Accounts Executive', 'Sasti'), entrySites: [{ site: 'Jayant', name: 'Jayant OC' }, { site: 'Sasti', name: 'Sasti OC' }] };
  const app = express(); app.use(express.json());
  app.use((req, res, next) => { req.dieselActor = person; req.activateEntryContext = () => true; next(); });
  app.use('/entries', createEntriesRouter(w.db));
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening'); t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port, refs = JSON.stringify([{ reference: order.id, kind: 'Order', amount: 1000 }]);
  const html = await (await fetch(base + '/entries/new/E3?' + new URLSearchParams({ site: 'Jayant', refs }))).text();
  const opened = /<body[^>]* data-actor="([^"]*)"/.exec(html)?.[1].replace(/&quot;/g, '"');
  assert.equal(opened, person.id, 'the form carries the person\'s own site and role');
  const save = await fetch(base + '/entries/record/' + randomUUID(), { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ actor: opened, type: 'E3', action: 'Submit', rev: 0, day, data: { location: 'CMPL Madhya Pradesh', references: refs, mode: 'RTGS', narration: 'Being amount paid' } }) });
  const body = await save.json();
  assert.equal(save.status, 200, JSON.stringify(body));
  assert.equal(w.store.list('Jayant').find(row => body.url.endsWith(row.id))?.site, 'Jayant', 'filed under the site of its references');
});

test('a payment advice needs Head – Accounts only, or just the OTP when the Payment approver list has people; its maker never approves it', async t => {
  const { mayApproveEntry } = await import('../entries/approval-roles.mjs');
  const w = setup(t);
  const order = w.put('E2', { supplier, terms: 'Advance' }, { value: 1000, vat: 10, litres: 10 });
  const maker = { ...actor(), login: 'siddharth' };
  const plain = w.store.write(randomUUID(), maker, { type: 'E3', action: 'Submit', rev: 0, day, data: { references: [{ reference: order.id, kind: 'Order', amount: 500 }] } });
  assert.deepEqual(plain.result.approvals, ['Head – Accounts'], 'no CFO step');
  assert.equal(plain.makerLogin, 'siddharth');
  const head = { ...actor('Head – Accounts'), login: 'siddharth' };
  assert.equal(mayApproveEntry(plain, head), false, 'the maker cannot approve after switching to Head – Accounts');
  assert.equal(mayApproveEntry(plain, { ...actor('Head – Accounts'), login: 'ashish' }), true);
  assert.throws(() => w.store.write(plain.id, head, { action: 'Approve', rev: plain.rev }), /another reviewer or stage/);
  // With people on the Payment approver list, the OTP is the one approval: no role steps.
  const db = openDieselDatabase(':memory:'); t.after(() => db.close());
  const held = createEntryStore(db, { holdPayment: () => true });
  const again = { id: randomUUID(), type: 'E2', site: 'Jayant', day, status: 'Posted', number: 'E2-held', data: { supplier, terms: 'Advance' }, result: { value: 1000, vat: 10, litres: 10 } };
  db.prepare('INSERT INTO entry_review_docs VALUES(?,?)').run(again.id, JSON.stringify(again));
  const otp = held.write(randomUUID(), maker, { type: 'E3', action: 'Submit', rev: 0, day, data: { references: [{ reference: again.id, kind: 'Order', amount: 1000 }] } });
  assert.deepEqual([otp.status, otp.result.approvals, otp.result.otpOnly], ['Awaiting approval', [], true]);
  assert.ok(held.decidePayment(otp.id, { status: 'approved', by: 'Suyog (OTP)' }));
  assert.equal(held.list('Jayant').find(row => row.id === otp.id).status, 'Awaiting Treasury');
});

test('Inter Unit Transfer approvers are told approval is in Diesel only, with no OTP', async () => {
  const { transferApproversPage } = await import('../indent-approval/transfer-approvers.mjs');
  const page = transferApproversPage({ name: 'Admin', approvers: [{ id: 1, site: 'Majri', name: 'Store Head', pulse_login: 'store.head', phone: '9000000001' }], sites: ['Majri'] });
  assert.match(page, /there is no OTP for Inter Unit Transfers/);
  assert.doesNotMatch(page, /for Telegram OTP|invite-copy/);
});

test('a passed bill is paid at its amount less the TDS taken on its basic: ₹1,30,000 − ₹100 = ₹1,29,900', t => {
  const w = setup(t);
  const credit = w.put('E2', { supplier, terms: 'Credit' }, { value: 130000, vat: 10, litres: 1000 });
  const receipt = w.put('E7', { po: credit.id }, { supplier });
  const bill = w.put('E8', { grn: receipt.id, bill: 'B-130', billDate: day, tdsPercent: 0.1 },
    { supplier, amount: 130000, payable: 130000, pbAmount: 130000, materialTotal: 100000, exciseDuty: 20000, vatAmount: 10000, tdsOn: 100000, tds: 100, netBalance: 129900, match: 'Passed' });
  const listed = w.store.paymentReferences(actor(), { day }).find(row => row.id === bill.id);
  assert.deepEqual([listed.total, listed.balance, listed.billAmount, listed.basic, listed.billTds], [129900, 129900, 130000, 100000, 100]);
  const preview = w.store.previewPayment(actor(), { day, data: { references: [{ reference: bill.id, kind: 'Bill', amount: 129900 }], tdsPercent: 0.1 } });
  assert.deepEqual([preview.amount, preview.tds, preview.net], [129900, 0, 129900], 'no second TDS, and the outflow is ₹1,29,900');
  assert.throws(() => w.store.previewPayment(actor(), { day, data: { references: [{ reference: bill.id, kind: 'Bill', amount: 130000 }] } }), /exceeds the available balance/);
  // An advance already paid on the PO comes off the bill as well.
  const advance = w.put('E2', { supplier, terms: 'Advance' }, { value: 130000, vat: 10, litres: 1000 });
  w.put('E3', { references: [] }, { supplier, amount: 50000, net: 49950, tds: 50, allocations: [{ reference: advance.id, kind: 'Order', po: advance.id, amount: 50000 }] });
  const grn2 = w.put('E7', { po: advance.id }, { supplier });
  const bill2 = w.put('E8', { grn: grn2.id, bill: 'B-131', billDate: day }, { supplier, amount: 130000, payable: 130000, tdsOn: 50000, tds: 50, netBalance: 129950, match: 'Passed' });
  assert.equal(w.store.paymentReferences(actor(), { day }).find(row => row.id === bill2.id).balance, 79950);
});

test('a passed bill is offered even when its purchase order is filed under another site, and the party is matched however it is written', t => {
  const w = setup(t);
  const order = { id: randomUUID(), type: 'E2', site: 'Majri', day, status: 'Posted', number: 'E2-elsewhere', data: { supplier, terms: 'Credit' }, result: { value: 130000, vat: 10, litres: 1000 } };
  w.db.prepare('INSERT INTO entry_review_docs VALUES(?,?)').run(order.id, JSON.stringify(order));
  const receipt = w.put('E7', { po: order.id }, { supplier: ' ' + supplier.toLowerCase() + ' ' });
  const bill = w.put('E8', { grn: receipt.id, bill: 'B-140', billDate: day }, { supplier: supplier.toLowerCase(), amount: 130000, payable: 130000, tdsOn: 100000, tds: 100, netBalance: 129900, match: 'Passed' });
  const listed = w.store.paymentReferences(actor(), { day }).find(row => row.id === bill.id);
  assert.ok(listed, 'the bill is listed');
  assert.deepEqual([listed.supplier, listed.balance], [supplier, 129900]);
  const preview = w.store.previewPayment(actor(), { day, data: { references: [{ reference: bill.id, kind: 'Bill', amount: 129900 }] } });
  assert.equal(preview.amount, 129900);
});

test('with a TDS percent of 0 the TDS deductible amount is 0', t => {
  const w = setup(t);
  const credit = w.put('E2', { supplier, terms: 'Credit' }, { value: 50000, vat: 10, litres: 500 });
  const receipt = w.put('E7', { po: credit.id }, { supplier });
  const bill = w.put('E8', { grn: receipt.id, bill: 'B-150', billDate: day, vat: 10 }, { amount: 40000, supplier });
  const preview = w.store.previewPayment(actor(), { day, data: { references: [{ reference: bill.id, kind: 'Bill', amount: 44000 }], tdsPercent: 0, tds: 0 } });
  assert.deepEqual([preview.tds, preview.tdsBase ?? 0], [0, 0]);
});

test('the TDS deducted on a payment advice is on its payment voucher: party Dr gross, TDS payable Cr, bank Cr net', () => {
  const [voucher] = paymentVouchers({ id: 'pa', site: 'Jayant', day: '2026-12-17', number: 'CMLL/PAD/X/00011', data: { location: 'CMPL Nagpur', tdsNature: 'TDS ON PURCHASE 194Q' },
    result: { supplier: 'RELIANCE INDUSTRIES LTD(BG)', amount: 500000, tds: 500, net: 499500, paymentBank: 'HDFC BANK', paymentMode: 'NEFT', utr: '1234567894', paymentDate: '2026-12-18', onAccount: true, allocations: [] } },
    [{ name: 'TDS 194Q PURCHASE OF GOODS PAYABLE' }]);
  assert.deepEqual(voucher.result.lines.map(line => [line.side, line.account, line.amount]),
    [['Dr', 'RELIANCE INDUSTRIES LTD(BG)', 500000], ['Cr', 'TDS 194Q PURCHASE OF GOODS PAYABLE', 500], ['Cr', 'HDFC BANK', 499500]]);
  assert.equal(voucher.result.total, 500000);
  assert.equal(voucher.data.narration, 'Being payment made to RELIANCE INDUSTRIES LTD(BG) vide CMLL/PAD/X/00011 · dated on 18/12/2026 NEFT UTR 1234567894', 'dated on the voucher date');
  assert.deepEqual([voucher.day, voucher.data.instrumentNo, voucher.data.instrumentDate], ['2026-12-18', '1234567894', '2026-12-18']);
});

test('a payment released at one site for another site\'s bill books branch accounting on the same voucher', () => {
  const accounts = [{ name: 'TDS 194Q PURCHASE OF GOODS PAYABLE' }, { name: 'CMPL BRANCH OFFICE SASTI OB' }, { name: 'CMPL BRANCH OFFICE LALPETH OB' }];
  const made = paymentVouchers({ id: 'pa', site: 'Sasti', day: '2026-12-17', number: 'CMLL/PAD/SCO/26-27/00011', data: { location: 'CMPL Nagpur' },
    result: { supplier: 'RELIANCE INDUSTRIES LTD(BG)', amount: 7823125, tds: 0, net: 7823125, paymentBank: 'ICICI', paymentMode: 'IMPS', utr: 'U123456', paymentDate: '2026-12-17',
      allocations: [{ site: 'Sasti', amount: 3226816 }, { site: 'Lalpeth OC', amount: 4596309 }] } }, accounts);
  assert.equal(made.length, 1, 'one voucher');
  assert.deepEqual(made[0].result.lines.map(line => [line.side, line.account, line.amount, line.location]), [
    ['Dr', 'RELIANCE INDUSTRIES LTD(BG)', 3226816, 'Sasti OC'],
    ['Dr', 'RELIANCE INDUSTRIES LTD(BG)', 4596309, 'Lalpeth OC'], ['Cr', 'CMPL BRANCH OFFICE SASTI OB', 4596309, 'Lalpeth OC'],
    ['Dr', 'CMPL BRANCH OFFICE LALPETH OB', 4596309, 'Sasti OC'],
    ['Cr', 'ICICI', 7823125, 'Sasti OC']]);
  assert.equal(made[0].site, 'Sasti');
});

test('payment advices paid before get their voucher rebuilt once: one voucher, TDS on it, extras superseded', t => {
  const w = setup(t);
  const order = w.put('E2', { supplier, terms: 'Advance' }, { value: 1000, vat: 10, litres: 10 });
  let advice = w.store.write(randomUUID(), actor(), { type: 'E3', action: 'Submit', rev: 0, day, data: { references: [{ reference: order.id, kind: 'Order', amount: 1000 }] } });
  while (advice.status === 'Awaiting approval') advice = w.store.write(advice.id, actor(advice.result.approvals[advice.stage]), { action: 'Approve', rev: advice.rev });
  const paid = w.store.write(advice.id, actor('Treasury'), { paymentMode:'RTGS',paymentBank:'SBI NAGPUR CA',bankCharges:0,paymentNotes:'Paid by Treasury',utrEvidence:[{name:'utr.png',base64:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='}],action: 'Confirm UTR', rev: advice.rev, utr: 'OLDPAY12345', paymentDate: day, paymentMode: 'NEFT', paymentBank: 'SBI NAGPUR CA' });
  // Make it look like an old posting: an old narration, a second voucher and the layout marker missing.
  const raw = id => JSON.parse(w.db.prepare('SELECT document FROM entry_review_docs WHERE id=?').get(id).document);
  const save = doc => w.db.prepare('UPDATE entry_review_docs SET document=? WHERE id=?').run(JSON.stringify(doc), doc.id);
  const voucher = raw(paid.result.paymentVoucher.id); voucher.data.narration = 'Being payment made vide old'; save(voucher);
  const second = { ...voucher, id: randomUUID(), number: 'CMLL/VCH/JOC/26-27/09999' }; w.db.prepare('INSERT INTO entry_review_docs VALUES(?,?)').run(second.id, JSON.stringify(second));
  const old = raw(paid.id); delete old.result.paymentLayout; old.result.paymentVouchers = [{ id: voucher.id }, { id: second.id }]; save(old);
  const again = createEntryStore(w.db);
  assert.match(raw(voucher.id).data.narration, /^Being payment made to /);
  assert.equal(raw(second.id).status, 'Superseded');
  const after = raw(paid.id); assert.equal(after.result.paymentLayout, 2); assert.equal(after.result.paymentVouchers, undefined);
  assert.equal(after.result.paymentVoucher.id, voucher.id, 'the voucher keeps its number');
  assert.ok(again);
});

test('an advance PO offers its basic value for TDS however its basic row is labelled, and from the typed rate of a footer PO', t => {
  const w = setup(t);
  const labelled = w.put('E2', { supplier, terms: 'Advance', litres: 1000, rateBreakup: JSON.stringify([{ label: 'Basic Rate (₹/Ltr)', rate: 80 }, { label: 'Basic Excise Duty', rate: 10 }, { label: 'VAT', rate: 10 }]) }, { value: 100000, vat: 10, litres: 1000 });
  const footer = w.put('E2', { supplier, terms: 'Advance', litres: 500, rateAfter: 84.5, footerRows: JSON.stringify([{ head: 'Basic Excise Duty', legend: 'OQA', rate: 7.8 }]) }, { value: 50000, vat: 10, litres: 500 });
  const offered = new Map(w.store.paymentReferences(actor(), { day }).map(row => [row.id, row]));
  assert.equal(offered.get(labelled.id).basic, 80000);
  assert.equal(offered.get(footer.id).basic, 42250);
  const preview = w.store.previewPayment(actor(), { day, data: { references: [{ reference: labelled.id, kind: 'Order', amount: 100000 }], tdsPercent: 0.1, tdsBasic: 80000 } });
  assert.deepEqual([preview.tdsBase, preview.tds], [80000, 80]);
});

test('an advance keeps its Basic amount for TDS as the base before the form has the Tax Master percent, so TDS is worked on it', t => {
  const w = setup(t);
  const order = w.put('E2', { supplier, terms: 'Advance', litres: 1000, rateBreakup: JSON.stringify([{ label: 'Basic rate', rate: 80 }]) }, { value: 100000, vat: 10, litres: 1000 });
  const first = w.store.previewPayment(actor(), { day, data: { references: [{ reference: order.id, kind: 'Order', amount: 100000 }], tdsBasic: 80000 } });
  assert.equal(first.tdsBase, 80000, 'the base the form multiplies by the Tax Master percent');
  const worked = w.store.previewPayment(actor(), { day, data: { references: [{ reference: order.id, kind: 'Order', amount: 100000 }], tdsBasic: 80000, tds: 80 } });
  assert.deepEqual([worked.tds, worked.tdsBase, worked.net], [80, 80000, 99920]);
});

test('Treasury confirms a payment only with every box filled, so the payment always reaches the Ledger', t => {
  const w = setup(t);
  const order = w.put('E2', { supplier, terms: 'Advance' }, { value: 10000, vat: 10, litres: 100 });
  let advice = w.store.write(randomUUID(), actor(), { type: 'E3', action: 'Submit', rev: 0, day, data: { references: [{ reference: order.id, kind: 'Order', amount: 10000 }], tdsBasic: 0, narration: 'Being amount paid against X Amt : 10000.00, vide NEFT' } });
  while (advice.status === 'Awaiting approval') advice = w.store.write(advice.id, { ...actor(), profile: roleKey(advice.result.approvals[advice.stage] ?? 'Head – Accounts'), id: 'Jayant-' + roleKey(advice.result.approvals[advice.stage] ?? 'Head – Accounts') }, { action: 'Approve', rev: advice.rev });
  assert.equal(advice.status, 'Awaiting Treasury');
  const treasury = { ...actor(), profile: roleKey('Treasury'), id: 'Jayant-' + roleKey('Treasury') };
  const full = { utr: 'UTR55555', paymentDate: day, paymentMode: 'RTGS', paymentBank: 'SBI NAGPUR CA', bankCharges: 0, paymentNotes: 'Paid', utrEvidence: [{ name: 'u.png', base64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=' }] };
  const confirm = body => w.store.write(advice.id, treasury, { action: 'Confirm UTR', rev: advice.rev, ...body });
  for (const [key, why] of [['paymentMode', /payment mode/], ['paymentBank', /paying bank/]]) {
    const { [key]: _gone, ...rest } = full;
    assert.throws(() => confirm(rest), why, key + ' is required');
  }
  // Treasury notes are optional: the payment confirms without them.
  // Treasury notes, bank charges and the payment evidence are optional.
  const { paymentNotes: _notes, bankCharges: _charges, utrEvidence: _evidence, ...noNotes } = full;
  const paid = confirm(noNotes);
  assert.equal(paid.status, 'Posted');
  assert.equal(paid.data.narration, 'Being amount paid against X Amt : 10000.00, vide RTGS dated on ' + day.split('-').reverse().join('/'), 'the narration carries the mode and the payment date');
  assert.ok(paid.result.paymentVouchers?.length || paid.result.paymentVoucher, 'the payment voucher is posted');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { freightFigures, tripRate } from './assets/freight-advice-figures.js';
import { freightAdvicePass, freightAdviceVouchers, freightTrips, isFreightAdvice } from './freight-advice.mjs';
import { freightAdviceFields, freightAdviceHeading } from './freight-advice-fields.mjs';
import { byId } from './catalog.mjs';

const day = '2026-12-02';
const grn = (id, number, extra = {}) => ({ id, type: 'E7', site: 'Jayant', status: 'Posted', day: '2026-11-24', number,
  data: { po: 'po1', transporter: 'ASHOK ROADWAYS', lrNo: 'LR-' + id, lrDate: '2026-11-21', vehicleNo: 'GJ37V9911', receiveDate: '2026-11-24', freightType: 'To Pay', ...extra.data },
  result: { invoiceLitres: 35000, received: 35000, accepted: 35000, rate: 90000, vehicle: 'GJ37V9911', ...extra.result } });
const order = { id: 'po1', type: 'E2', site: 'Jayant', status: 'Posted', day: '2026-11-01', number: 'PO1', data: { freightRate: 4.25 }, result: { shortageRate: 138900 } };
const rows = [order, grn('g1', 'CMPL/PUR/26-27/018427'), grn('g2', 'CMPL/PUR/26-27/018432', { result: { received: 34932, accepted: 34932 } }),
  grn('g3', 'CMPL/PUR/26-27/018500', { data: { transporter: 'OTHER LOGISTICS' } })];
const options = { gstMode: 'FCM18', tdsRate: '2', tdsOn: 'BILLED', passOn: 'LEAST', rateRule: 'BILL', transType: 'INTER', roundTds: 'Yes' };
const advice = (trips, extra = {}) => ({ location: 'CMPL Madhya Pradesh', party: 'ASHOK ROADWAYS', bill: 'AR/P/0442/26-27', billDate: '2026-11-30', fromDate: '2026-11-21', toDate: '2026-11-24', ...options, trips, ...extra });
const context = (all = rows) => ({ doc: { id: 'fa1', site: 'Jayant', day }, all });

test('each trip is passed on the least of chalan and reached quantity, with GST, TDS and the shortage deduction', () => {
  const f = freightFigures([{ chalan: 35000, reached: 34932, billRate: 4.25, toleranceMode: 'NONE', dedRate: 138.9 }], options);
  const [row] = f.rows;
  assert.deepEqual([row.pass, row.shortage, row.dedQty], [34932, 68, 68]);
  assert.deepEqual([row.billed, row.passAmt, row.freightDed], [148750, 148461, 289]);
  assert.equal(row.gst, 26722.98, 'FCM 18% on the pass freight');
  assert.equal(row.tds, 2975, '2% on the billed freight, rounded to ₹ 1');
  assert.equal(row.shortageDed, 9445, '68 L at ₹ 138.90');
  assert.equal(row.net, 148461 + 26722.98 - 2975 - 9445);
  const tolerated = freightFigures([{ chalan: 35000, reached: 34932, billRate: 4.25, toleranceMode: 'Qty', tolerance: 50, dedRate: 138.9 }], options);
  assert.equal(tolerated.rows[0].dedQty, 18, '50 L of the 68 L shortage are allowed');
  const intra = freightFigures([{ chalan: 1000, reached: 1000, billRate: 4 }], { ...options, transType: 'INTRA', gstMode: 'FCM5' });
  assert.deepEqual(intra.gstSplit, [100, 100], 'CGST + SGST within the state');
  const rcm = freightFigures([{ chalan: 1000, reached: 1000, billRate: 4 }], { ...options, gstMode: 'RCM5' });
  assert.deepEqual([rcm.total.gst, rcm.rcm], [0, 200], 'under RCM the company pays the GST, shown as a memo');
  assert.equal(tripRate({ billRate: 4.5, contractRate: 4.25 }, 'LOWER'), 4.25, 'Lower Rate passes at the PO rate');
  assert.equal(tripRate({ billRate: 4.5, contractRate: 4.25 }, 'BILL'), 4.5);
});

test('Get Record offers the site’s posted GRNs of the transporter that no other advice holds', () => {
  const trips = freightTrips(rows, 'Jayant');
  assert.deepEqual(trips.map(trip => trip.grn), ['g1', 'g2', 'g3']);
  assert.equal(trips[0].contractRate, 4.25, 'the rate comes from the purchase order');
  assert.equal(trips[0].dedRate, 138.9, 'the shortage rate of the order, per litre');
  const held = { id: 'old', type: 'E9', site: 'Jayant', status: 'Posted', data: { trips: [{ grn: 'g1' }] }, result: {} };
  assert.deepEqual(freightTrips([...rows, held], 'Jayant').map(trip => trip.grn), ['g2', 'g3']);
});

test('passing checks every trip against its GRN and works the advice out from the GRN quantities', () => {
  const result = freightAdvicePass(advice([{ grn: 'g1', billRate: 4.25 }, { grn: 'g2', billRate: 4.25, chalan: 1, reached: 1 }]), context());
  assert.deepEqual([result.chalanQty, result.reachedQty, result.passQty], [70000, 69932, 69932], 'quantities from the GRNs, not the form');
  assert.equal(result.debit, 9445);
  assert.deepEqual(result.approvals, []);
  assert.throws(() => freightAdvicePass(advice([{ grn: 'g3', billRate: 4 }]), context()), /carried by OTHER LOGISTICS, not ASHOK ROADWAYS/);
  assert.throws(() => freightAdvicePass(advice([{ grn: 'g1', billRate: 4 }, { grn: 'g1', billRate: 4 }]), context()), /twice/);
  assert.throws(() => freightAdvicePass(advice([]), context()), /Press Get Record/);
  const typed = rows.map(row => row.id === 'g1' ? { ...row, data: { ...row.data, transporter: 'TYPED BY HAND ROADLINES' } } : row);
  assert.throws(() => freightAdvicePass(advice([{ grn: 'g1', billRate: 4 }], { party: 'TYPED BY HAND ROADLINES' }), context(typed)), /is not in the Account Master/);
  const passed = { id: 'p1', type: 'E9', site: 'Jayant', status: 'Posted', number: 'FA1', data: { party: 'ASHOK ROADWAYS', bill: 'AR/P/0442/26-27', billDate: '2026-11-30', trips: [{ grn: 'g2' }] }, result: {} };
  assert.throws(() => freightAdvicePass(advice([{ grn: 'g1', billRate: 4 }]), context([...rows, passed])), /already passed in this financial year/);
  assert.throws(() => freightAdvicePass(advice([{ grn: 'g2', billRate: 4 }], { bill: 'NEW' }), context([...rows, passed])), /already on another freight advice/);
});

test('a passed advice makes one transport voucher: the full bill, each deduction on its own line, the shortage to Price Difference', () => {
  const result = freightAdvicePass(advice([{ grn: 'g1', billRate: 4.25 }, { grn: 'g2', billRate: 4.25 }]), context());
  const made = freightAdviceVouchers({ id: 'fa1', site: 'Jayant', day, number: 'FA1', data: advice([]), result }, []);
  const lines = made.freight.data.lines, side = s => lines.filter(row => row.side === s).reduce((sum, row) => sum + row.amount, 0);
  assert.equal(Math.round(side('Dr') * 100), Math.round(side('Cr') * 100), 'the voucher balances');
  assert.equal(made.debitNote, undefined, 'no separate debit note');
  assert.deepEqual(lines.slice(0, 3).map(row => [row.side, row.account]), [['Dr', 'GR/IR ACCOUNT FREIGHT'], ['Cr', 'ASHOK ROADWAYS'], ['Dr', 'INPUT IGST']]);
  assert.deepEqual(lines.slice(-2).map(row => [row.side, row.account, row.amount]), [['Dr', 'ASHOK ROADWAYS', 9445], ['Cr', 'PRICE DIFFERENCE A/C', 9445]]);
  assert.ok(lines.some(row => row.side === 'Cr' && row.account === 'TDS 194C PAYABLE') && lines.some(row => row.side === 'Dr' && row.account === 'ASHOK ROADWAYS' && row.amount === result.tds));
  assert.match(made.freight.data.narration, /Party bill no\. AR\/P\/0442\/26-27 party bill date 30-11-2026/);
});

test('the form is the Freight Advice layout; older debit notes keep their own', () => {
  const doc = { id: 'n1', type: 'E9', site: 'Jayant', day, rev: 0, status: 'Draft', data: {}, result: {} };
  const html = freightAdviceFields({ businessDay: day }, doc, byId.E9, rows);
  for (const text of ['Freight Advice Details', 'Trip-wise Freight (LR / GRN)', 'Footer, Deductions &amp; Net Payable', 'Get Record', 'TRANSPORTATION (194C)', 'name="trips"', 'Net Payable Amount'])
    assert.ok(html.includes(text), text);
  assert.match(freightAdviceHeading(doc), /Freight Advice/);
  assert.equal(isFreightAdvice({ data: { grn: 'g1', bill: 'F1' } }), false);
  assert.equal(isFreightAdvice({ data: { location: 'Jayant OC' } }), true);
});

test('the location is chosen on the form; trips of another location, or of two sites, are refused', async () => {
  assert.throws(() => freightAdvicePass(advice([{ grn: 'g1', billRate: 4 }], { location: 'CMPL Nagpur' }), context()), /trips are of CMPL Madhya Pradesh, not CMPL Nagpur/);
  const { freightAdviceWriter } = await import('./freight-advice.mjs');
  const actor = { id: 'a', site: 'Jayant', profile: 'entry-accounts-executive' };
  assert.throws(() => freightAdviceWriter(actor, { location: 'CMPL Madhya Pradesh', trips: [{ grn: 'x' }, { grn: 'y' }], siteOf: id => id === 'x' ? 'Jayant' : 'Dudhichua', sites: [] }), /One freight advice holds the trips of one site/);
  const html = freightAdviceFields({ businessDay: day, freightTrips: [] }, { id: 'n2', type: 'E9', site: 'Jayant', day, rev: 0, status: 'Draft', data: {}, result: {} }, byId.E9, rows);
  assert.match(html, /<select name="location"[^>]*>.*<option selected>CMPL Madhya Pradesh<\/option>/s);
  assert.match(html, /<option>CMPL Nagpur<\/option>/);
});

test('deleting a Freight Advice removes its freight voucher and debit note, and never gives its numbers again', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const { createEntryStore } = await import('./entry-store.mjs');
  const db = new DatabaseSync(':memory:'), store = createEntryStore(db);
  const put = doc => db.prepare('INSERT INTO entry_review_docs(id,document) VALUES(?,?)').run(doc.id, JSON.stringify(doc));
  const base = { site: 'Jayant', day, rev: 2, status: 'Posted', created: new Date().toISOString() };
  put({ ...base, id: 'fa', type: 'E9', maker: 'Jayant-accounts', number: 'CMLL/DNF/JOC/26-27/00001', data: { location: 'CMPL Madhya Pradesh', trips: [] }, result: { voucher: { id: 'v1' }, debitNote: { id: 'v2' } } });
  put({ ...base, id: 'v1', type: 'E21', maker: 'Pulse', number: 'CMLL/VCH/JOC/26-27/00007', data: { freightAdvice: 'fa' }, result: {} });
  put({ ...base, id: 'v2', type: 'E21', maker: 'Pulse', number: 'CMLL/VCH/JOC/26-27/00008', data: { freightAdvice: 'fa' }, result: {} });
  put({ ...base, id: 'v3', type: 'E21', maker: 'Pulse', number: 'CMLL/VCH/JOC/26-27/00006', data: {}, result: {} });
  db.exec("INSERT INTO entry_review_numbers VALUES('JOC','E21','26-27',8),('JOC','E9','26-27',1)");
  assert.throws(() => store.removeFreightAdvice('fa', { id: 'someone-else' }), /only the person who made it/);
  store.removeFreightAdvice('fa', { id: 'Jayant-accounts' });
  assert.deepEqual(db.prepare('SELECT id FROM entry_review_docs ORDER BY id').all().map(row => row.id), ['v3'], 'other vouchers stay');
  assert.deepEqual(db.prepare("SELECT type,n FROM entry_review_numbers ORDER BY type").all().map(row => [row.type, row.n]), [['E21', 8], ['E9', 1]], 'deleted numbers are never given again');
});

test('an older one-GRN debit note can be deleted too, and its page shows only its own boxes', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const { createEntryStore } = await import('./entry-store.mjs');
  const db = new DatabaseSync(':memory:'), store = createEntryStore(db);
  db.prepare('INSERT INTO entry_review_docs(id,document) VALUES(?,?)').run('old', JSON.stringify({ id: 'old', type: 'E9', site: 'Jayant', day, rev: 1, status: 'Posted', maker: 'Jayant-accounts', number: 'CMLL/DNF/JOC/26-27/00009', data: { grn: 'g1', bill: '012', billDate: day }, result: { party: 'Transporter', debit: 9000 } }));
  store.removeFreightAdvice('old', { id: 'Jayant-accounts' });
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM entry_review_docs').get().n, 0);
  const { debitNoteHeading } = await import('./freight-advice-fields.mjs');
  assert.match(debitNoteHeading({ id: 'old', rev: 1 }, 'Debit note and freight bill'), /data-fa-delete="old"/);
});

test('every Diesel page shows the person signed in, with Log out', async () => {
  const { profileMenu } = await import('./entry-shell.mjs');
  const html = profileMenu({ hosted: true, site: 'Majri', profile: 'entry-5', person: { name: 'Ashish Kumar Thakur', email: 'ashish@cmll.in', site: 'Head Office, Chandrapur', sites: ['Sasti OC', 'Chandrapur'] }, employee: { empId: 'CMLL0123' } });
  for (const text of ['Ashish Kumar Thakur', '>AK<', 'CMLL0123', '<span>Site</span><b>CMPL Chandrapur</b>', '<span>Access</span><b>Sasti OC, CMPL Chandrapur</b>', 'action="/api/sign-out"', 'Log out']) assert.ok(html.includes(text), text);
  assert.doesNotMatch(html, /Majri|Accounts Executive/, 'the site and role Diesel is working in are not shown as the person\'s own');
  const { profileSites } = await import('./entry-shell.mjs'), { entrySites } = await import('./entry-sites.mjs');
  const every = entrySites.map(row => row.name);
  assert.deepEqual(profileSites({ site: 'Corporate Office, Nagpur', sites: every }), { site: 'CMPL Nagpur', access: 'All sites' });
  assert.deepEqual(profileSites({ sites: ['Sasti OC'] }), { site: 'Sasti OC', access: '' });
  assert.deepEqual(profileSites({}), { site: '', access: '' });
  assert.equal(profileMenu({ site: 'Jayant', profile: 'entry-5' }), '', 'no menu on the local review, which has no sign-in');
});

test('the LOGIC_FOR_DIESEL example: 35,000 L dispatched, 34,500 L received, freight ₹7/L with 18% GST, TDS 2%, shortage at ₹118/L', () => {
  const result = { party: 'RADHA', billed: 245000, freight: 241500, gst: 43470, gstMode: 'FCM18', tds: 4830, debit: 59000, passQty: 34500, shortageQty: 500 };
  const made = freightAdviceVouchers({ id: 'fa9', site: 'Jayant', day, number: 'FA9', data: { party: 'RADHA', bill: 'R1', billDate: day, transType: 'INTER' }, result }, []);
  assert.deepEqual(made.freight.data.lines.map(row => [row.side, row.account, row.amount]), [
    ['Dr', 'GR/IR ACCOUNT FREIGHT', 241500], ['Cr', 'RADHA', 289100], ['Dr', 'INPUT IGST', 43470], ['Dr', 'RADHA', 630],
    ['Cr', 'TDS 194C PAYABLE', 4830], ['Dr', 'RADHA', 4830], ['Dr', 'RADHA', 3500], ['Dr', 'RADHA', 59000], ['Cr', 'PRICE DIFFERENCE A/C', 59000]]);
  assert.equal(made.freight.result.total, 352930, 'Dr and Cr both ₹ 3,52,930');
});

test('a passed freight bill makes the transporter a debit note — every party Dr deduction but TDS — numbered as its voucher, a PDF and a drafted email', async () => {
  const { freightDebitNote, debitNoteMail, transporterEmail } = await import('./freight-debit-note.mjs');
  const { freightDebitNotePdf } = await import('./freight-debit-note-pdf.mjs');
  const result = freightAdvicePass(advice([{ grn: 'g1', billRate: 4.25 }, { grn: 'g2', billRate: 4.25 }]), context());
  const passed = { id: 'fa1', type: 'E9', site: 'Jayant', day, number: 'FA1', status: 'Posted', data: advice([]), result: { ...result, voucher: { number: 'CMLL/VCH/JOC/26-27/00009' } } };
  const lines = freightAdviceVouchers(passed, []).freight.data.lines;
  const partyDr = lines.filter(row => row.side === 'Dr' && row.account === 'ASHOK ROADWAYS').reduce((sum, row) => sum + row.amount, 0);
  const note = freightDebitNote(passed);
  assert.equal(note.number, 'CMLL/VCH/JOC/26-27/00009', 'the debit note has the transporter voucher number');
  assert.equal(Math.round(note.amount * 100), Math.round((partyDr - result.tds) * 100), 'the debit note is the transporter deductions except TDS');
  assert.ok(note.lines.some(row => /Diesel shortage · GRN/.test(row.description) && row.amount === 9445));
  assert.equal(note.language, 'English');
  const mail = debitNoteMail(note, '');
  assert.deepEqual([mail.status, mail.to], ['Drafted · no email ID', '']);
  assert.match(mail.subject, /^Debit Note CMLL\/VCH\/JOC\/26-27\/00009 · ₹ /);
  assert.equal(debitNoteMail(note, 'ar@example.com').status, 'Drafted');
  assert.equal(transporterEmail('ASHOK ROADWAYS', [{ 'A/C Name': 'Ashok Roadways', 'Office Email Id': 'accounts@ashok.example' }]), 'accounts@ashok.example');
  const bytes = await freightDebitNotePdf(note);
  assert.equal(Buffer.from(bytes).subarray(0, 4).toString(), '%PDF');
  assert.equal(freightDebitNote({ ...passed, result: { ...passed.result, trips: passed.result.trips.map(trip => ({ ...trip, shortageDed: 0, freightDed: 0 })), gst: passed.result.gst, billed: passed.result.freight } }), null, 'nothing deducted, no debit note');
});

test('a passed freight bill page offers the Debit Note PDF and shows its drafted email', async () => {
  const { detailPage } = await import('./entry-page.mjs');
  const result = freightAdvicePass(advice([{ grn: 'g1', billRate: 4.25 }, { grn: 'g2', billRate: 4.25 }]), context());
  const passed = { id: 'fa1', type: 'E9', site: 'Jayant', day, rev: 1, number: 'FA1', status: 'Posted', data: advice([]), result: { ...result, voucher: { number: 'CMLL/VCH/JOC/26-27/00009' } } };
  const html = detailPage({ site: 'Jayant', businessDay: day }, passed, rows, [], null, byId.E9);
  assert.match(html, /href="\/entries\/record\/fa1\/debit-note\.pdf"[^>]*>⬇ Debit Note PDF/);
  assert.match(html, /class="fdn-mail"[\s\S]*Debit Note CMLL\/VCH\/JOC\/26-27\/00009[\s\S]*Drafted/);  // The Debit Note No. box shows the debit note's number and opens its PDF; with nothing deducted it stays empty.
  assert.match(html, /Debit Note No\. \(shortage recovery\)<\/label><div class="pb-ro"><a href="\/entries\/record\/fa1\/debit-note\.pdf"[^>]*>CMLL\/VCH\/JOC\/26-27\/00009<\/a><\/div><span class="pb-help">₹ [\d,.]+ · opens the debit note PDF/);
  const clean = { ...passed, result: { ...passed.result, trips: passed.result.trips.map(trip => ({ ...trip, shortageDed: 0, freightDed: 0 })), billed: passed.result.freight } };
  assert.match(detailPage({ site: 'Jayant', businessDay: day }, clean, rows, [], null, byId.E9), /Debit Note No\. \(shortage recovery\)<\/label><div class="pb-ro">—<\/div><span class="pb-help">Nothing was deducted/);
});

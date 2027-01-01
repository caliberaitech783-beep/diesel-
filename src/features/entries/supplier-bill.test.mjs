import assert from 'node:assert/strict';
import test from 'node:test';
import { accountsAndClose } from './accounts-and-close.mjs';
import { billFigures, passFigures } from './assets/supplier-bill-figures.js';
import { supplierBillFields, supplierBillHeading } from './supplier-bill-fields.mjs';
import { supplierBillChoices, supplierBillWriter } from './supplier-bills.mjs';
import { byId } from './catalog.mjs';
import { firstPassDay } from './supplier-bill.mjs';
import { businessDay } from './entry-rules.mjs';
import { paymentReferences } from '../payment-advice/payment-references.mjs';

const day = businessDay();
const lines = [{ chq: 40000, rec: 39956, rate: 107.95274 }];

test('bill footer and pass figures follow the Purchase Bill & Pass template', () => {
  const bill = billFigures(lines, { bedRate: 7.8, vatPercent: 14.9 });
  assert.equal(bill.base, 4318109.6);
  assert.equal(bill.bed, 312000);
  assert.equal(bill.vat, 689886.33);
  assert.equal(bill.roundOff, 0.07);
  assert.equal(bill.pb, 5319996);
  assert.equal(bill.received, 39956);
  const typed = billFigures(lines, { bedRate: 7.8, vatPercent: 14.9, roundOff: '-0.6' });
  assert.equal(typed.pb, 5319995.33);
  assert.equal(typed.typedRoundOff, true);
  const pass = passFigures(bill, { tdsPercent: 0.1 });
  assert.deepEqual([pass.tds, pass.deducted, pass.net], [4318, 4318, 5315678]);
});

const grn = { id: 'grn-1', type: 'E7', site: 'Jayant OC', status: 'Posted', rev: 1, day, number: 'CMLL/GRN/JOC/26-27/00001',
  data: { supplier: 'SANA PETROLEUM', po: 'po-1', refDocNo: '606189449', refDocDate: day, vehicleNo: 'GJ39T8928',
    materials: [{ material: 'Diesel (HSD BS VI)', invoiceQty: 40000, receivedQty: 39956, rate: 107.95274 }] }, result: { supplier: 'SANA PETROLEUM' } };
const order = { id: 'po-1', type: 'E2', site: 'Jayant OC', status: 'Posted', day, number: 'CMLL/PO/JOC/26-27/00001', data: { supplier: 'SANA PETROLEUM', transactionType: 'Intra State', exciseRate: 7.8, vatPercent: 14.9 }, result: {} };
const values = { grn: 'grn-1', documentType: 'PURCHASE', location: 'CMPL Madhya Pradesh', party: 'SANA PETROLEUM', bill: '606189449', billDate: day, supplyNature: 'Non-GST supplies',
  companyGstin: '27AAFCC6938B2ZP', bedRate: 7.8, vat: 14.9, passDate: day, tdsNature: 'NO TDS', tdsPercent: 0, invoiceFile: [{ id: 'f1', name: 'invoice.pdf' }] };
const context = (all = [grn, order]) => ({ doc: { id: 'bill-1', day }, all, linked: () => grn });

test('passing a bill posts it at its P.B. amount and refuses mismatches with the reason', () => {
  const result = accountsAndClose.E8(values, context());
  assert.deepEqual(result.approvals, []);
  assert.equal(result.pbAmount, 5319996);
  assert.equal(result.companyGstin, '27AAFCC6938B2ZP');
  assert.equal(result.payable, 5319996);
  assert.equal(result.netBalance, 5319996);
  assert.equal(result.supplier, 'SANA PETROLEUM');
  assert.throws(() => accountsAndClose.E8({ ...values, location: 'CMPL Nagpur' }, context()), /belongs to CMPL Madhya Pradesh, not CMPL Nagpur/);
  assert.throws(() => accountsAndClose.E8({ ...values, companyGstin: '27AAF' }, context()), /company GSTIN 27AAF is not 15 characters/);
  assert.throws(() => accountsAndClose.E8({ ...values, invoiceFile: undefined }, context()), /Attach the supplier invoice/);
  assert.throws(() => accountsAndClose.E8({ ...values, passDate: undefined }, context()), /Select the pass date/);
  // The bill number can be typed to the supplier's own number; an empty one is refused.
  assert.doesNotThrow(() => accountsAndClose.E8({ ...values, bill: 'INV/26-27/778' }, context()));
  assert.throws(() => accountsAndClose.E8({ ...values, bill: '  ' }, context()), /Enter the bill number/);
  const passed = { id: 'bill-0', type: 'E8', status: 'Posted', number: 'CMLL/SBM/JOC/26-27/00001', data: { grn: 'grn-1', party: 'SANA PETROLEUM', bill: '606189449', billDate: day }, result: {} };
  assert.throws(() => accountsAndClose.E8(values, context([grn, order, passed])), /already passed for the GRN/);
});

test('pending bills list unbilled posted GRNs with their materials, and a bill is filed under its GRN site', () => {
  const actor = { site: 'Jayant OC', profile: 'accounts-executive', id: 'Jayant OC-accounts-executive', entrySites: [{ site: 'Jayant OC', name: 'Jayant OC' }] };
  const { bills } = supplierBillChoices(actor, () => [grn, order]);
  assert.equal(bills.length, 1);
  assert.equal(bills[0].bill, '606189449');
  assert.equal(bills[0].location, 'CMPL Madhya Pradesh');
  assert.equal(bills[0].po, 'CMLL/PO/JOC/26-27/00001');
  assert.equal(bills[0].gstin, '27BAXPS0814G1ZB');
  assert.equal(bills[0].pan, 'BAXPS0814G');
  assert.deepEqual(bills[0].lines.map(line => [line.chq, line.rec, line.hsn]), [[40000, 39956, '27101930']]);
  const billed = { id: 'b', type: 'E8', site: 'Jayant OC', status: 'Posted', data: { grn: 'grn-1' }, result: {} };
  assert.equal(supplierBillChoices(actor, () => [grn, order, billed]).bills.length, 0);
  assert.throws(() => supplierBillWriter(actor, { grn: '', siteOf: () => undefined }), /Choose a pending bill/);
});

test('the Purchase bill form opens blank in the template layout', () => {
  const doc = { id: 'n', type: 'E8', site: 'Jayant OC', day, rev: 0, status: 'Draft', data: {}, result: {} };
  const actor = { site: 'Jayant OC', businessDay: day, supplierBills: { bills: [], drafts: [] }, tdsRates: [{ label: 'TDS ON PURCHASE · 194Q', names: ['TDS ON PURCHASE'], rate: 0.1 }] };
  const html = supplierBillFields(actor, doc, byId.E8, []);
  assert.doesNotMatch(html, /Surcharge on TDS|Cess on TDS|surchargePercent|cessPercent|Currency/);
  for (const text of ['Bill Details', 'Material &amp; GRN', 'Pass', 'Basic Excise Duty', 'P.B. Amount', 'Net Balance', 'Passed on challan quantity', 'TDS ON PURCHASE · 194Q'])
    assert.ok(html.includes(text), text);
  assert.match(html, /<select name="location"[^>]*><option value="" selected>/);
  assert.match(html, /<select name="supplyNature"[^>]*><option value="" selected>/);
  assert.doesNotMatch(html, /Last 3 Digit GSTIN|gstinLast3/);
  assert.match(html, /<label>Company GSTIN<\/label><div class="pb-ro" data-pb="companyGstin">—<\/div><input type="hidden" name="companyGstin" value="">/);
  const located = supplierBillFields({ ...actor, locationGst: { 'CMPL Madhya Pradesh': '23AAFCC6938B2ZX' } }, { ...doc, data: { location: 'CMPL Madhya Pradesh' } }, byId.E8, []);
  assert.match(located, /data-pb="companyGstin">23AAFCC6938B2ZX<\/div><input type="hidden" name="companyGstin" value="23AAFCC6938B2ZX">/);
  assert.match(located, /data-pb-company-gst>\{"CMPL Madhya Pradesh":"23AAFCC6938B2ZX"\}/);
  assert.match(supplierBillHeading(doc, actor), /Purchase Bill <span class="pb-status">Draft/);
  assert.match(supplierBillHeading({ ...doc, rev: 1 }, actor), /Bill Saved · Pass Pending/);
});

test('a passed bill is offered to the payment advice at its P.B. amount', () => {
  const passed = { id: 'bill-1', type: 'E8', site: 'Jayant OC', status: 'Posted', day, data: { grn: 'grn-1', bill: '606189449', billDate: day, vat: 14.9 },
    result: { supplier: 'SANA PETROLEUM', amount: 5319996, payable: 5319996 } };
  const advice = { id: 'pa', type: 'E3', site: 'Jayant OC', day, data: {}, result: {} };
  const bill = paymentReferences(advice, [grn, { ...order, result: { value: 1 } }, passed]).find(row => row.id === 'bill-1');
  assert.equal(bill.total, 5319996);
});

test('the bill takes the basic rate from the purchase order breakup, not the landed rate', () => {
  const actor = { site: 'Jayant OC', profile: 'accounts-executive', id: 'Jayant OC-accounts-executive', entrySites: [{ site: 'Jayant OC', name: 'Jayant OC' }] };
  const priced = { ...order, data: { ...order.data, rateBreakup: [{ label: 'Basic rate', rate: 88.5 }, { label: 'Excise duty', rate: 7.8 }, { label: 'Landed Rate', rate: 115 }] } };
  const [bill] = supplierBillChoices(actor, () => [grn, priced]).bills;
  assert.equal(bill.lines[0].rate, 88.5);
  assert.equal(bill.lines[0].rateSource, 'Basic rate');
  assert.equal(supplierBillChoices(actor, () => [grn, order]).bills[0].lines[0].rate, 107.95274, 'an order without a breakup keeps the GRN rate');
});

test('E8 is called Purchase bill everywhere it is listed', () => {
  assert.equal(byId.E8.name, 'Purchase bill');
});

test('a saved bill opens even when a Tax Master (TDS) row carries no section names', () => {
  const html = supplierBillFields({ site: 'Jayant OC', businessDay: day, tdsRates: [{ label: '194Q TDS ON PURCHASE', rate: 0.1 }],
    supplierBills: { bills: [{ id: 'grn-1', site: 'Jayant OC', party: 'SANA PETROLEUM', bill: '606189449', billDate: day, tdsNature: 'TDS ON PURCHASE', lines: [{ chq: 1, rec: 1, rate: 1 }], grn: { no: 'G1' } }], drafts: [] } },
    { id: 'b', day, rev: 1, status: 'Draft', data: { ...values, invoiceFile: [] } }, byId.E8, []);
  assert.match(html, /name="tdsNature"/);
});

test('Basic Excise Duty and VAT come from the purchase order\'s Rate Master breakup, so the bill equals the order', async () => {
  const { orderDuties, grnBill } = await import('./supplier-bills.mjs');
  const rateBreakup = [{ label: 'Basic rate', rate: 92.28703 }, { label: 'Less: Discount on Basic price', rate: 0 }, { label: 'Excise duty', rate: 1.8 },
    { label: 'Additional Excise duty', rate: 2 }, { label: 'Special Additional Excise duty', rate: 0 }, { label: 'AID', rate: 4 }, { label: 'CST', rate: 14.91297 }, { label: 'Landed Rate', rate: 115 }];
  const order = { id: 'po', type: 'E2', number: 'CMLL/POD/SCO/26-27/00005', data: { rateBreakup, transactionType: 'Inter State' } };
  assert.deepEqual(orderDuties(order), { bedRate: 7.8, vatPercent: 14.9000025278 }, 'VAT % as it is, not rounded to 14.9');
  const grn = { id: 'g', type: 'E7', site: 'Sasti OC', day, number: 'CMLL/GRN/SCO/26-27/00003', data: { po: 'po', supplier: 'RELIANCE INDUSTRIES LTD(BG)', refDocNo: '118211', materials: [{ material: 'Diesel (HSD BS VI)', invoiceQty: 35000, receivedQty: 35000, rate: 92.28703 }] } };
  const bill = grnBill(grn, [order, grn]);
  assert.deepEqual([bill.bedRate, bill.vatPercent], [7.8, 14.9000025278]);
  // CST ₹2.20 on ₹87.80: 2.5056947608 %, not 2.51 %, so 20 kL bills ₹18,00,000 like its order, not ₹18,00,076.
  const plain = { id: 'p2', type: 'E2', number: 'P2', data: { rateBreakup: [{ label: 'Basic rate', rate: 80 }, { label: 'Excise duty', rate: 7.8 }, { label: 'CST', rate: 2.2 }] } };
  const duties = orderDuties(plain);
  assert.equal(duties.vatPercent, 2.5056947608);
  assert.equal(billFigures([{ chq: 20000, rec: 20000, rate: 80 }], { bedRate: duties.bedRate, vatPercent: duties.vatPercent }).pb, 1800000);
  const figures = billFigures(bill.lines, { bedRate: bill.bedRate, vatPercent: bill.vatPercent });
  assert.equal(figures.pb, 4025000, '35,000 L at the landed ₹115');
  assert.deepEqual(orderDuties({ data: { exciseRate: 5, vatPercent: 12 } }), { bedRate: 5, vatPercent: 12 }, 'an older order keeps its typed figures');
  assert.equal(grnBill(grn, [{ ...order, data: { ...order.data, rateBreakup: rateBreakup.map(row => row.label.startsWith('Less') ? { ...row, rate: 2 } : row) } }, grn]).lines[0].rate, 90.28703, 'the discount comes off the basic rate');
});

test('an invoice attached on the Material In or the GRN is carried to the bill, so it is not uploaded again', async () => {
  const { grnBill } = await import('./supplier-bills.mjs');
  const inward = { id: 'mi-1', type: 'E18', site: 'Jayant OC', status: 'Posted', number: 'CMLL/MTI/JOC/26-27/00001', data: { invoiceFile: [{ id: 'f9', name: '0606207859.PDF' }] }, result: {} };
  const fromInward = { ...grn, data: { ...grn.data, materialIn: inward.number } };
  const all = [fromInward, order, inward];
  assert.deepEqual(grnBill(fromInward, all).invoice, { files: [{ id: 'f9', name: '0606207859.PDF' }], from: 'Material In CMLL/MTI/JOC/26-27/00001' });
  const data = { ...values, invoiceFile: undefined };
  accountsAndClose.E8(data, { doc: { id: 'bill-1', day }, all, linked: () => fromInward });
  assert.deepEqual(data.invoiceFile, [{ id: 'f9', name: '0606207859.PDF' }], 'the bill keeps the carried invoice');
  // A file attached on the GRN itself comes first; one chosen on the bill is kept as it is.
  const ownGrn = { ...fromInward, data: { ...fromInward.data, invoiceFile: [{ id: 'g1', name: 'grn.pdf' }] } };
  assert.equal(grnBill(ownGrn, [ownGrn, order, inward]).invoice.from, 'GRN CMLL/GRN/JOC/26-27/00001');
  const typed = { ...values };
  accountsAndClose.E8(typed, { doc: { id: 'bill-1', day }, all, linked: () => fromInward });
  assert.deepEqual(typed.invoiceFile, [{ id: 'f1', name: 'invoice.pdf' }]);
});

test('the purchase bill keeps VAT to the paisa; only the round off rounds', async () => {
  const { billFigures } = await import('./assets/supplier-bill-figures.js');
  const bill = billFigures([{ chq: 1000, rate: 92.28703 }], { bedRate: 7.8, vatPercent: 14.9 });
  assert.equal(bill.vat, Math.round((92287.03 + 7800) * 14.9) / 100);
  assert.equal(bill.vat, 14912.97);
  assert.equal(bill.pb, Math.round(bill.base + bill.bed + bill.vat));
});

test('pending bills are listed newest bill date first, then newest GRN date', () => {
  const actor = { site: 'Jayant OC', profile: 'accounts-executive', id: 'Jayant OC-accounts-executive', entrySites: [{ site: 'Jayant OC', name: 'Jayant OC' }] };
  const made = [['A', '2020-12-26', '2026-12-30'], ['B', '2026-12-23', '2026-12-27'], ['C', '2026-12-28', '2026-12-29'], ['D', '2026-12-23', '2026-12-28'], ['E', '', '2026-12-28']]
    .map(([bill, refDocDate, on]) => ({ ...grn, id: 'grn-' + bill, day: on, data: { ...grn.data, refDocNo: bill, refDocDate } }));
  assert.deepEqual(supplierBillChoices(actor, () => [...made, order]).bills.map(row => row.bill), ['C', 'D', 'B', 'A', 'E']);
});

test('the Purchase Bill Posting Date goes one day back, or to an earlier receiving date, never before the bill', () => {
  const back = n => new Date(Date.parse(day + 'T00:00:00Z') - n * 864e5).toISOString().slice(0, 10);
  assert.equal(firstPassDay(day, day), back(1)); assert.equal(firstPassDay(back(4), day), back(4)); assert.equal(firstPassDay('2027-01-01', '2027-01-01'), '2026-12-31');
  const older = { ...grn, data: { ...grn.data, refDocDate: back(5) } }, pass = (passDate, received = day, source = older) => accountsAndClose.E8({ ...values, billDate: source.data.refDocDate, passDate }, { doc: { id: 'bill-1', day: received }, all: [source, order], linked: () => source });
  assert.doesNotThrow(() => pass(back(1))); assert.doesNotThrow(() => pass(back(3), back(3)));
  assert.throws(() => pass(back(2)), /too old/); assert.throws(() => pass(back(-1)), /in the future/); assert.throws(() => pass(back(1), day, grn), /before the bill date/);
  const html = supplierBillFields({ site: 'Jayant OC', businessDay: day }, { id: 'x', rev: 0, type: 'E8', day, site: 'Jayant OC', status: 'Draft', data: {}, result: {} }, byId.E8, []);
  assert.match(html, new RegExp('name="passDate"[^>]*min="' + back(1) + '"[^>]*max="' + day + '"'));
});

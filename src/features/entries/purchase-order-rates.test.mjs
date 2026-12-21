import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { validateFields } from './entry-rules.mjs';
import { breakupColumns } from './purchase-order.mjs';
import { breakupAmounts, depotsFor, vatPercent, percentText, pickRate, rateBreakup, ratesFor } from './assets/purchase-order-rates.js';
import { dieselRateRows } from './diesel-rates.mjs';
import { purchaseOrderTotals } from './assets/purchase-order-totals.js';
import { purchaseOrderExportRows } from './entry-register.mjs';
import { openDieselDatabase } from '../../data/database.mjs';
import { createEntryStore } from './entry-store.mjs';
import { review, roleKey } from './review-masters.mjs';
import { byId } from './catalog.mjs';
import { businessDay } from './entry-rules.mjs';
import { detailPage } from './entry-page.mjs';

const record = values => ({ status: 'saved', values: { 'Price basis (EXMI / Delivered)': 'EXMI', ...values } });
const master = dieselRateRows([
  record({ Location: 'CMPL Madhya Pradesh', Supplier: 'RELIANCE INDUSTRIES LTD(BG)', Depot: 'HAJIRA', 'Effective from': '2026-11-25', 'Basic rate (₹/Ltr)': '111.43412',
    'Diesel rate (₹/Ltr), worked out': '137', 'Freight rate (₹/Ltr)': '2.5', 'Gross landed cost (₹/Ltr)': '139.5', 'Net landed cost (₹/Ltr)': '115.1' }),
  // Saved before the field was renamed.
  record({ Location: 'CMPL Madhya Pradesh', Supplier: 'RELIANCE INDUSTRIES LTD(BG)', Depot: 'JAMNAGAR', 'Effective from': '2026-11-25',
    'Diesel rate (₹/Ltr), worked out': '137.2', 'Transportation rate (₹/Ltr)': '3', 'Gross landed cost (₹/Ltr)': '140.2' }),
  record({ Location: 'CMPL Nagpur', Supplier: 'ANGEL LOGISTICS', Depot: '25', 'Effective from': '2026-11-03', 'Effective to': '2026-11-11', 'Diesel rate (₹/Ltr), worked out': '1206.7' }),
  { status: 'deleted', values: { Supplier: 'GONE', 'Diesel rate (₹/Ltr), worked out': '1' } },
]);

test('a purchase order takes its rates from the Rate Master record for the vendor, location, date and depot', () => {
  assert.equal(master.length, 3);
  assert.equal(master[1].freight, 3, 'a rate saved as Transportation rate is read as the freight rate');
  const ask = more => pickRate(master, { supplier: 'RELIANCE INDUSTRIES LTD(BG)', location: 'CMPL Madhya Pradesh', day: '2026-11-27', ...more });

  const unsure = ask({});
  assert.equal(unsure.rate, null);
  assert.match(unsure.reason, /HAJIRA and JAMNAGAR.*Lifting Location/);
  const hajira = ask({ depot: 'hajira' }).rate;
  assert.deepEqual(ratesFor(hajira), { netRate: 137, freightRate: 2.5, freightDeductionRate: 137, landedRate: 137 }, 'the order takes the master’s Landed Rate');
  assert.equal(ratesFor(ask({ depot: 'Reliance Jamnagar terminal' }).rate).landedRate, 137.2);

  assert.match(ask({ depot: 'HAJIRA', day: '2026-11-20' }).reason, /valid on the PO date/);
  assert.match(pickRate(master, { supplier: 'ANGEL LOGISTICS', location: 'CMPL Nagpur', day: '2026-11-27' }).reason, /valid on the PO date/);
  assert.equal(pickRate(master, { supplier: 'ANGEL LOGISTICS', location: 'CMPL Nagpur', day: '2026-11-05' }).rate.diesel, 1206.7);
  assert.match(pickRate(master, { supplier: 'ANGEL LOGISTICS', location: 'CMPL Madhya Pradesh', day: '2026-11-05' }).reason, /at CMPL Madhya Pradesh/);
  assert.match(pickRate(master, { supplier: 'SOMEONE ELSE', day: '2026-11-27' }).reason, /No rate in the Rate Master for this vendor/);
  assert.deepEqual(pickRate(master, {}), { rate: null, reason: '' });
  assert.equal(ratesFor(null), null);
});

test('the order form has one Net Rate, saves without a rate before discount and shows the fetched landed rate', t => {
  assert.equal(purchaseOrderTotals({ litres: 1000, rateAfter: 137, landedRate: 139.5 }).landedRate, 139.5);
  assert.equal(purchaseOrderTotals({ litres: 1000, rateAfter: 137, basis: 'Ex-depot', freightRate: 2 }).landedRate, 139, 'worked out when none is fetched');

  const db = openDieselDatabase(':memory:'); t.after(() => db.close());
  const store = createEntryStore(db), day = businessDay();
  const actor = role => ({ site: 'Jayant', profile: roleKey(role), id: 'Jayant-' + roleKey(role), name: role });
  let indent = store.write(randomUUID(), actor(byId.E1.maker), { type: 'E1', rev: 0, day, action: 'Submit', data: { litres: 5000, requiredBy: 0, reason: review.reasons[0] } });
  while (indent.status === 'Awaiting approval') indent = store.write(indent.id, actor(indent.result.approvals[indent.stage]), { action: 'Approve', rev: indent.rev });
  const data = { indent: indent.id, supplier: review.supplier, depot: review.depot, basis: 'Delivered', terms: 'Credit', undersigned: 'Buyer', transactionType: 'Inter State',
    supplyNature: 'Non-GST Supplies', loadingOnGross: 'Yes', litres: 1000, rateAfter: 137, landedRate: 139.5, freightRate: 0, tolerance: 0, shortageFrom: 'Vendor', shortageMethod: 'Fixed', freightDeductionRate: 137 };
  const buyer = { ...actor(byId.E2.maker), dieselRates: master };
  const order = store.write(randomUUID(), buyer, { type: 'E2', rev: 0, day, action: 'Submit', data });
  assert.equal(order.result.value, 137000);
  assert.equal(order.result.landedRate, 139.5);
  assert.equal(order.result.invoiceDiscount, 0);
  assert.throws(() => store.write(randomUUID(), buyer, { type: 'E2', rev: 0, day, action: 'Submit', data: { ...data, rateAfter: undefined } }), /Enter the Gross Invoice Rate/);

  const form = detailPage(buyer, store.fresh('E2', buyer), store.list('Jayant'), [], null);
  assert.match(form, /<th>Basic Rate<\/th><th>Basic Amount<\/th><th>GRN No\.<\/th>/);
  assert.match(form, /<span>Gross Invoice Rate \(₹\/L\)<b class="req" aria-hidden="true">\*<\/b><\/span><input name="rateAfter"/);
  // The P.O. Amount box comes after the breakup and before Freight & Logistics.
  assert.ok(form.indexOf('Breakup of the P.O. Amount') < form.indexOf('data-order="total"') && form.indexOf('data-order="total"') < form.indexOf('Freight &amp; Logistics'));
  assert.match(form, /name="rateAfter"[^>]*aria-label="Landed Rate"/);
  assert.match(form, /<output class="po-amount" data-order="amount">/);
  assert.ok(form.indexOf('Tax &amp; Supply') < form.indexOf('Material Details'), 'Tax and Supply comes before the material');
  assert.match(form, /<input type="hidden" name="landedRate" value="">/);
  assert.match(form, /data-rate-note data-rates="\[\{[^"]*HAJIRA[^"]*" data-location="CMPL Madhya Pradesh" hidden>/);
  for (const gone of ['rateBefore', 'Rate Before Disc.', 'Rate After Disc.', 'Material In No.', 'Net Rate', 'Final Calculation', 'data-foot=']) assert.ok(!form.includes(gone), gone + ' is off the form');

  const sheet = purchaseOrderExportRows([order], store.list('Jayant'));
  assert.ok(sheet[0].includes('Landed Rate') && !sheet[0].includes('Net Rate') && !sheet[0].includes('Landed Rate (per Litre)') && !sheet[0].includes('Rate Before Disc.') && !sheet[0].includes('Rate After Disc.'));
  assert.equal(sheet[1][sheet[0].indexOf('Landed Rate')], 137);
});

test('an order chooses its lifting location from the vendor’s depots and saves the breakup of its amount', async t => {
  const rates = dieselRateRows([record({ Location: 'CMPL Madhya Pradesh', Supplier: 'RELIANCE INDUSTRIES LTD(BG)', Depot: 'HAJIRA', 'Effective from': '2026-11-25', 'Basic rate (₹/Ltr)': '117.22176',
    'Discount (₹/Ltr) on Basic price': '1', 'Excise duty (₹/Ltr)': '1.8', 'Additional Excise duty (₹/Ltr)': '2', 'AID (₹/Ltr)': '4', 'CST (₹/Ltr)': '18.62824', 'Landed Rate (₹/Ltr)': '142.65' }), ...[]]);
  assert.deepEqual(depotsFor(master, { supplier: 'RELIANCE INDUSTRIES LTD(BG)', location: 'CMPL Madhya Pradesh', day: '2026-11-27' }), ['HAJIRA', 'JAMNAGAR']);
  assert.deepEqual(depotsFor(master, { supplier: 'ANGEL LOGISTICS', location: 'CMPL Nagpur', day: '2026-11-27' }), [], 'an expired rate offers no depot');
  assert.deepEqual(depotsFor(master, {}), []);

  const rows = rateBreakup(rates[0]);
  assert.deepEqual(rows.map(row => [row.label, row.rate]), [['Basic rate', 117.22176], ['Less: Discount on Basic price', 1], ['Excise duty', 1.8], ['Additional Excise duty', 2],
    ['Special Additional Excise duty', 0], ['AID', 4], ['VAT', 18.62824], ['Landed Rate', 142.65]]);
  const worked = breakupAmounts(rows, 1000, 142650);
  assert.deepEqual([worked[0].amount, worked[1].amount, worked.at(-1).amount, worked.at(-1).total], [117221.76, 1000, 142650, true]);
  assert.deepEqual(rateBreakup(null, 95), [{ label: 'Landed Rate', rate: 95 }], 'a typed rate has no components');
  assert.deepEqual(rateBreakup(null, ''), []);

  // Saved with the order, shown on its form, its saved view and its PDF sheet.
  const db = openDieselDatabase(':memory:'); t.after(() => db.close());
  const store = createEntryStore(db), day = businessDay();
  const actor = role => ({ site: 'Jayant', profile: roleKey(role), id: 'Jayant-' + roleKey(role), name: role });
  let indent = store.write(randomUUID(), actor(byId.E1.maker), { type: 'E1', rev: 0, day, action: 'Submit', data: { litres: 5000, requiredBy: 0, reason: review.reasons[0] } });
  while (indent.status === 'Awaiting approval') indent = store.write(indent.id, actor(indent.result.approvals[indent.stage]), { action: 'Approve', rev: indent.rev });
  const order = store.write(randomUUID(), actor(byId.E2.maker), { type: 'E2', rev: 0, day, action: 'Save draft', data: { indent: indent.id, supplier: review.supplier, depot: 'HAJIRA', basis: 'Delivered',
    terms: 'Credit', undersigned: 'Buyer', transactionType: 'Inter State', supplyNature: 'Non-GST Supplies', loadingOnGross: 'Yes', litres: 1000, rateAfter: 142.65, landedRate: 142.65, tolerance: 0,
    shortageFrom: 'Vendor', shortageMethod: 'None', rateBreakup: JSON.stringify(rows) } });
  assert.equal(JSON.parse(order.data.rateBreakup).length, 8, 'a draft keeps the rows as sent');
  const form = detailPage(actor(byId.E2.maker), order, store.list('Jayant'), [], null);
  assert.match(form, /data-breakup><table><caption>Breakup of the P\.O\. Amount<\/caption>/);
  assert.match(form, /<th scope="row">Basic rate<\/th><td><\/td><td>117\.2218<\/td><td>1,17,221\.76<\/td>/);
  assert.match(form, /data-order="basicRate"[^>]*>117\.22176<\/output><\/td>\s*<td><output class="po-amount" data-order="amount">₹ 1,17,221\.76<\/output>/, 'Basic Rate (5 decimals) and Basic Amount from the Rate Master basic rate');
  assert.match(form, /<tr class="total"><th scope="row">Gross Invoice Rate \/ P\.O\. Amount<\/th><td><\/td><td>142\.65<\/td><td>1,42,650\.00<\/td>/);
  const { purchaseOrderSheet } = await import('./purchase-order-pdf.mjs');
  const sheet = purchaseOrderSheet(order, store.list('Jayant'));
  assert.deepEqual(sheet.breakup.at(-1), ['Gross Invoice Rate / P.O. Amount', '', '142.6500', '1,42,650.00']);
  assert.ok(!sheet.sections.flatMap(([, pairs]) => pairs.map(([label]) => label)).includes('Freight Contract No.'));
  assert.match(detailPage(actor(byId.E2.maker), store.fresh('E2', actor(byId.E2.maker)), store.list('Jayant'), [], null), /data-breakup hidden>/);
});

test('lifting locations and the rate master’s depots come from the Depot Master, by supplier', async () => {
  const { supplierDepotRows } = await import('../masters/supplier-depots.mjs');
  const { liftingLocations } = await import('./assets/purchase-order-rates.js');
  const depots = supplierDepotRows([
    { status: 'saved', values: { 'Supplier (A/C Code)': 'RELIANCE INDUSTRIES LTD(BG)', 'Depot name': 'HAZIRA', Status: 'Active' } },
    { status: 'saved', values: { 'Supplier (A/C Code)': 'RELIANCE INDUSTRIES LTD(BG)', 'Depot name': 'JAMNAGAR', Status: 'Active' } },
    { status: 'saved', values: { 'Supplier (A/C Code)': 'RELIANCE INDUSTRIES LTD(BG)', 'Depot name': 'OLD YARD', Status: 'Inactive' } },
    { status: 'saved', values: { 'Supplier (A/C Code)': 'NAYARA ENERGY LIMITED', 'Depot name': 'JAMNAGAR', Status: 'Active' } },
    { status: 'deleted', values: { 'Supplier (A/C Code)': 'NAYARA ENERGY LIMITED', 'Depot name': 'GONE', Status: 'Active' } },
  ]);
  assert.deepEqual(depots.map(row => row.depot), ['HAZIRA', 'JAMNAGAR', 'JAMNAGAR'], 'inactive and deleted depots are left out');
  const order = { supplier: 'reliance industries ltd(bg)', location: 'CMPL Madhya Pradesh', day: '2026-11-27' };
  assert.deepEqual(liftingLocations(depots, master, order), ['HAZIRA', 'JAMNAGAR'], 'the Depot Master’s names, not the Rate Master’s');
  assert.deepEqual(liftingLocations(depots, master, { ...order, supplier: 'NAYARA ENERGY LIMITED' }), ['JAMNAGAR']);
  // A vendor with no depot on file falls back to the depots its rates name, then to typing.
  assert.deepEqual(liftingLocations([], master, order), ['HAJIRA', 'JAMNAGAR']);
  assert.deepEqual(liftingLocations(depots, master, { ...order, supplier: 'SOMEONE ELSE' }), []);

  const { recordsPage } = await import('../masters/records-page.mjs');
  const { masterDefinition } = await import('../masters/records-fields.mjs');
  const { masters } = await import('../masters/catalog.mjs');
  assert.equal(masters.find(entry => entry.slug === 'supplier-depot-master').name, 'Depot Master');
  const form = recordsPage({ master: masterDefinition('diesel-rate-master'), actor: { id: 'm', name: 'Maker' }, rows: [], creating: true, editingAllowed: true, submissionsOnly: true, supplierDepots: depots });
  assert.match(form, /name="Depot"[^>]*data-field-key="rate-depot"[^>]*list="field-\d+-options"/);
  assert.match(form, /<datalist id="field-\d+-options"><option value="HAZIRA"><\/option><option value="JAMNAGAR"><\/option><\/datalist>/);
  assert.match(form, /data-depot-map value="\[\{&quot;supplier&quot;:&quot;RELIANCE INDUSTRIES LTD\(BG\)&quot;,&quot;depot&quot;:&quot;HAZIRA&quot;,&quot;place&quot;:&quot;[^&]*&quot;\}/);
  assert.match(form, /data-field-key="rate-supplier"/);
});

test('the payment section fetches TDS from the masters, works out the net amount and writes the narration', async t => {
  const { tdsRateFor, paymentAmounts, paymentNarration } = await import('./assets/purchase-order-rates.js');
  const { tdsRateRows } = await import('./diesel-rates.mjs');
  const { accountVendor } = await import('./account-vendors.mjs');
  const rates = tdsRateRows([{ status: 'saved', values: { 'Tax Section Code': '194Q', 'Tax Section Name': 'TDS ON PURCHASE', 'Payee category': 'Company', 'Rate with PAN (%)': '0.1' } },
    { status: 'saved', values: { 'Tax Section Name': 'TDS ON FREIGHT', 'Payee category': 'Company', 'Rate with PAN (%)': '2' } }, { status: 'deleted', values: { 'Tax Section Name': 'GONE', 'Rate with PAN (%)': '9' } }]);
  assert.equal(rates.length, 2);
  assert.equal(tdsRateFor(rates, { nature: 'tds on purchase', payee: 'Company' }), 0.1);
  assert.equal(tdsRateFor(rates, { nature: 'TDS ON SOMETHING ELSE', payee: 'Company' }), undefined, 'no rule: the percent is typed');
  assert.equal(tdsRateFor(rates, { nature: '', payee: 'Company' }), undefined);
  // The live Tax Master (TDS) uses the workbook's own headings, and holds the purchase rule as its 194Q record.
  const { taxMasterRecords } = await import('./diesel-rates.mjs');
  const { companyRecords } = await import('../company-records/company-records.mjs');
  const live = tdsRateRows(taxMasterRecords([], companyRecords('tax-master-tds')));
  assert.equal(tdsRateFor(live, { nature: 'TDS ON PURCHASE', payee: 'Company' }), 0.1, 'Reliance (BG): TDS ON PURCHASE takes the 194Q record');
  assert.equal(tdsRateFor(live, { nature: 'Sec 194Q', payee: 'Company' }), 0.1);
  assert.equal(tdsRateFor(live, { nature: 'SOMETHING ELSE', payee: 'Company' }), undefined);
  const edited = [{ code: 'TDS_194Q_GOODS', status: 'saved', values: { TDS_Code: 'TDS_194Q_GOODS', Nature_of_Payment: 'Purchase of Goods', 'Standard_Rate_%': '0.2', Status: 'Active' } }];
  assert.equal(tdsRateFor(tdsRateRows(taxMasterRecords(edited, companyRecords('tax-master-tds'))), { nature: 'TDS ON PURCHASE', payee: 'Company' }), 0.2, 'a record saved in Diesel replaces the workbook one');
  assert.equal(tdsRateFor(tdsRateRows([{ values: { ...edited[0].values, Status: 'Inactive' } }]), { nature: 'TDS ON PURCHASE' }), undefined, 'an inactive record gives no rate');
  assert.deepEqual([accountVendor('NAYARA ENERGY LIMITED').tdsNature, accountVendor('NAYARA ENERGY LIMITED').tdsPayee], ['TDS ON PURCHASE', 'Company']);

  // The figures on the owner's payment template: 40,43,917 paid, 0.1% on 32,46,510.05, net 40,40,670.
  assert.deepEqual(paymentAmounts({ amount: 4043917, tdsBase: 3246510.05, tdsPercent: 0.1 }), { amount: 4043917, tdsBase: 3246510.05, tds: 3247, worked: 3247, net: 4040670 });
  assert.deepEqual(paymentAmounts({ amount: 142650, tdsBase: '', tdsPercent: '0.1' }), { amount: 142650, tdsBase: 142650, tds: 143, worked: 143, net: 142507 }, 'the whole amount is deductible unless another is typed');
  // A TDS amount typed by hand stands, and the net amount follows it.
  assert.deepEqual(paymentAmounts({ amount: 142650, tdsPercent: 0.1, tdsAmount: '150.5' }), { amount: 142650, tdsBase: 142650, tds: 150.5, worked: 143, net: 142499.5 });
  assert.equal(paymentAmounts({ amount: 1000 }).net, 1000);
  assert.equal(paymentNarration({ party: 'NAYARA ENERGY LIMITED', number: 'CMLL/JOC/PO/26-27/001', amount: 4043917, mode: 'RTGS', reference: 'UTR1', date: '2026-04-10' }),
    'Being amount paid against NAYARA ENERGY LIMITED Purchase Order No. : CMLL/JOC/PO/26-27/001 Amt : 4043917, vide RTGS No. : UTR1, Dated : 10-04-2026');
  assert.equal(paymentNarration({ party: '', amount: 5 }), '');

  const db = openDieselDatabase(':memory:'); t.after(() => db.close());
  const store = createEntryStore(db), day = businessDay();
  const actor = role => ({ site: 'Jayant', profile: roleKey(role), id: 'Jayant-' + roleKey(role), name: role });
  let indent = store.write(randomUUID(), actor(byId.E1.maker), { type: 'E1', rev: 0, day, action: 'Submit', data: { litres: 5000, requiredBy: 0, reason: review.reasons[0] } });
  while (indent.status === 'Awaiting approval') indent = store.write(indent.id, actor(indent.result.approvals[indent.stage]), { action: 'Approve', rev: indent.rev });
  const buyer = { ...actor(byId.E2.maker), tdsRates: rates };
  const order = store.write(randomUUID(), buyer, { type: 'E2', rev: 0, day, action: 'Submit', data: { indent: indent.id, supplier: review.supplier, depot: 'HAZIRA', basis: 'Delivered', terms: 'Advance',
    undersigned: 'Buyer', transactionType: 'Inter State', supplyNature: 'Non-GST Supplies', loadingOnGross: 'Yes', litres: 1000, rateAfter: 142.65, tolerance: 0, shortageFrom: 'Vendor', shortageMethod: 'None',
    tdsNature: 'TDS ON PURCHASE', tdsPayee: 'Company', tdsPercent: 0.1, paymentMode: 'RTGS', paymentRef: 'UTR1', paymentRefDate: day, paymentUrgent: 'Yes', paymentNarration: 'Being amount paid' } });
  assert.deepEqual([order.result.payAmount, order.result.tdsAmount, order.result.netPayable], [142650, 143, 142507]);
  assert.throws(() => store.write(randomUUID(), buyer, { type: 'E2', rev: 0, day, action: 'Submit', data: { ...order.data, tdsPercent: 101 } }), /TDS cannot be more than 100%/);
  assert.throws(() => store.write(randomUUID(), buyer, { type: 'E2', rev: 0, day, action: 'Submit', data: { ...order.data, tdsAmount: 200000 } }), /TDS amount cannot be more than the amount to pay/);
  // The same details are accepted when the full payment is not an advance, and a typed TDS amount is kept.
  const later = store.write(randomUUID(), buyer, { type: 'E2', rev: 0, day, action: 'Submit', data: { ...order.data, terms: 'Credit', litres: 500, advanceAmount: 50000, tdsAmount: 60, paymentAdviceNo: 'PA/9' } });
  assert.deepEqual([later.data.terms, later.result.payAmount, later.result.tdsAmount, later.result.netPayable, later.data.paymentAdviceNo], ['Credit', 50000, 60, 49940, 'PA/9']);
  // The payment section has its own page, opened from the link on the order; the order form no longer shows it.
  const { paymentPage, paymentPath } = await import('./purchase-order-payment.mjs');
  const orderForm = detailPage(buyer, store.fresh('E2', buyer), store.list('Jayant'), [], null);
  for (const gone of ['<dt>Party Name</dt>', 'Is Full Payment as Advance?', 'data-pay-urgent', 'data-terms=']) assert.ok(!orderForm.includes(gone), gone);
  assert.match(orderForm, /<a aria-disabled="true">Payment section<\/a> <span>Save the purchase order first/);
  assert.match(orderForm, /<input type="hidden" name="terms" value=""><input type="hidden" name="advanceAmount" value="">/, 'a saved order carries its payment details through an edit');
  const saved = detailPage(buyer, order, store.list('Jayant'), []);
  assert.ok(saved.includes('<a href="' + paymentPath(order) + '">Open the payment section →</a>'));
  const form = paymentPage(buyer, order);
  const boxes = [...form.matchAll(/name="(advanceAmount|tdsPercent|tdsBase|tdsAmount)"/g)].map(match => match[1]);
  assert.deepEqual(boxes, ['advanceAmount', 'tdsPercent', 'tdsBase', 'tdsAmount'], 'TDS percent comes before the deductible amount, then the TDS amount');
  for (const part of ['<dt>Party Name</dt>', '<dt>Amount to Be Paid</dt><dd>₹ 1,42,650.00</dd>', '<dt>TDS Payee Cat.</dt>', 'href="/master-data?master=tax-master-tds"', 'data-pay="net"',
    '<select name="paymentMode"', '<option value="RTGS" selected>RTGS</option>', 'name="paymentBank"', 'name="paymentRef"', 'name="paymentRefDate" type="date"', 'data-pay-urgent checked', 'name="paymentNarration" readonly',
    'data-terms="Advance" aria-pressed="true"', 'purchase-order-payment.js', 'Save payment',
    'data-tds-rates="[{&quot;names&quot;:[&quot;194Q&quot;,&quot;TDS ON PURCHASE&quot;]']) assert.ok(form.includes(part), part);
  for (const gone of ['EMI', 'WCT', 'Sur Charge', 'Manual Rounding', 'Print Cheque']) assert.ok(!form.includes(gone), gone);

  // Saving the payment section changes the payment details only: the order keeps its status, quantity and amount.
  const paid = store.savePayment(order.id, buyer, { rev: order.rev, data: { terms: 'Credit', advanceAmount: 50000, tdsPercent: 0.1, tdsAmount: 60, paymentMode: 'NEFT', paymentAdviceNo: 'PA/9' } });
  assert.deepEqual([paid.status, paid.data.litres, paid.result.value, paid.data.terms, paid.data.paymentMode, paid.data.paymentAdviceNo, paid.data.paymentRef], [order.status, 1000, 142650, 'Credit', 'NEFT', 'PA/9', undefined]);
  assert.deepEqual([paid.result.payAmount, paid.result.tdsAmount, paid.result.netPayable], [50000, 60, 49940]);
  assert.throws(() => store.savePayment(order.id, buyer, { rev: order.rev, data: { terms: 'Credit' } }), /has changed/);
  assert.throws(() => store.savePayment(order.id, buyer, { rev: paid.rev, data: {} }), /Choose Yes or No/);
  assert.throws(() => store.savePayment(order.id, buyer, { rev: paid.rev, data: { terms: 'Advance', advanceAmount: 200000 } }), /cannot be more than the PO amount/);
  assert.throws(() => store.savePayment(order.id, buyer, { rev: paid.rev, data: { terms: 'Advance', paymentMode: 'Barter' } }), /Choose a listed/);
  // A purchase order can now be saved without the payment answer.
  const { terms, tdsNature, tdsPayee, tdsPercent, paymentMode, paymentRef, paymentRefDate, paymentUrgent, paymentNarration: narration, ...plain } = order.data;
  const bare = store.write(randomUUID(), buyer, { type: 'E2', rev: 0, day, action: 'Submit', data: { ...plain, litres: 500 } });
  assert.deepEqual([bare.data.terms, bare.result.value], [undefined, 71325]);
  // The purchase order itself, on screen and as a PDF, has no payment section.
  const { purchaseOrderSheet } = await import('./purchase-order-pdf.mjs');
  assert.ok(!purchaseOrderSheet(paid, store.list('Jayant')).closing.some(([title]) => title === 'Payment'));
});

test('the payment section opens from the purchase order and saves on its own page', async t => {
  const { once } = await import('node:events');
  const { createLocalWorkspace } = await import('../local-workspace/app.mjs');
  const db = openDieselDatabase(':memory:');
  const server = createLocalWorkspace(db).listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => { await new Promise(resolve => server.close(resolve)); db.close(); });
  const origin = 'http://127.0.0.1:' + server.address().port, store = createEntryStore(db), day = businessDay();
  const actor = role => ({ site: 'Jayant', profile: roleKey(role), id: 'Jayant-' + roleKey(role), name: role });
  let indent = store.write(randomUUID(), actor(byId.E1.maker), { type: 'E1', rev: 0, day, action: 'Submit', data: { litres: 5000, requiredBy: 0, reason: review.reasons[0] } });
  while (indent.status === 'Awaiting approval') indent = store.write(indent.id, actor(indent.result.approvals[indent.stage]), { action: 'Approve', rev: indent.rev });
  const order = store.write(randomUUID(), actor(byId.E2.maker), { type: 'E2', rev: 0, day, action: 'Submit', data: { indent: indent.id, supplier: review.supplier, depot: 'HAZIRA', basis: 'Delivered',
    undersigned: 'Buyer', transactionType: 'Inter State', supplyNature: 'Non-GST Supplies', loadingOnGross: 'Yes', litres: 1000, rateAfter: 142.65, tolerance: 0, shortageFrom: 'Vendor', shortageMethod: 'None' } });

  const path = '/entries/record/' + order.id + '/payment';
  assert.ok((await (await fetch(origin + '/entries/record/' + order.id)).text()).includes('<a href="' + path + '">Open the payment section →</a>'));
  const page = await fetch(origin + path);
  assert.equal(page.status, 200);
  const html = await page.text();
  for (const part of ['<h1>Payment</h1>', 'Is Full Payment as Advance?', 'data-total="142650"', 'Save payment']) assert.ok(html.includes(part), part);
  assert.equal((await fetch(origin + '/entries/record/' + randomUUID() + '/payment')).status, 404);
  assert.equal((await fetch(origin + '/entries/record/' + indent.id + '/payment')).status, 404, 'only a purchase order has a payment section');

  const post = body => fetch(origin + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin }, body: JSON.stringify(body) });
  const who = html.match(/data-actor="([^"]*)"/)[1];
  assert.equal((await post({ actor: 'someone-else', rev: order.rev, data: { terms: 'Advance' } })).status, 403);
  const refused = await post({ actor: who, rev: order.rev, data: { advanceAmount: 500 } });
  assert.deepEqual([refused.status, (await refused.json()).error], [422, 'Choose Yes or No for "Is Full Payment as Advance?".']);
  const saved = await post({ actor: who, rev: order.rev, data: { terms: 'Advance', advanceAmount: 100000, tdsPercent: 0.1, paymentMode: 'RTGS', paymentRef: 'UTR9' } });
  assert.deepEqual([saved.status, (await saved.json()).url], [200, path + '?saved=1']);
  const after = store.read(order.id, 'Jayant');
  assert.deepEqual([after.status, after.data.terms, after.data.advanceAmount, after.data.paymentRef, after.result.netPayable, after.result.value], [order.status, 'Advance', 100000, 'UTR9', 99900, 142650]);
  assert.match(await (await fetch(origin + path + '?saved=1')).text(), /Payment details saved\./);
  // Once approved, the link opens a new Payment Advice (the Workspace form) with this PO chosen for its balance.
  let approved = store.read(order.id, 'Jayant');
  while (approved.status === 'Awaiting approval') approved = store.write(approved.id, actor(approved.result.approvals[approved.stage]), { action: 'Approve', rev: approved.rev });
  assert.equal(approved.status, 'Posted');
  const jump = await fetch(origin + path, { redirect: 'manual' });
  assert.equal(jump.status, 303);
  const target = new URL(jump.headers.get('location'), origin);
  assert.equal(target.pathname, '/entries/new/E3');
  assert.deepEqual(JSON.parse(target.searchParams.get('refs')), [{ reference: order.id, kind: 'Order', amount: 142650 }]);
  assert.equal((await fetch(target)).status, 200);
});

test('a rate component of zero is saved with the order, and a negative one is refused', () => {
  const type = { fields: [{ key: 'rateBreakup', label: 'Rate breakup', type: 'rows', columns: breakupColumns, optional: true }] };
  const rows = [{ label: 'Basic rate', rate: 90 }, { label: 'Discount', rate: 0 }];
  assert.deepEqual(validateFields(type, { rateBreakup: rows }).rateBreakup, rows);
  assert.throws(() => validateFields(type, { rateBreakup: [{ label: 'Discount', rate: -1 }] }), /Rate breakup row 1: Rate \(₹\/L\) cannot be negative\./);
});

test('the breakup shows Round Off just above the Gross Invoice Rate / P.O. Amount row, and a CST row of an older order reads as VAT', async () => {
  const { breakupRows } = await import('./purchase-order-fields.mjs');
  const html = breakupRows([{ label: 'Basic rate', rate: 92.28 }, { label: 'CST', rate: 13.75 }, { label: 'Landed Rate', rate: 106.03 }], 1000, 106030, 0.4);
  assert.match(html, /<th scope="row">VAT<\/th>[^]*<tr class="po-roundoff"><th scope="row">Round Off<\/th><td><\/td><td><\/td><td>0\.40<\/td><\/tr><tr class="total">/);
});

test('the PO breakup shows the VAT rate in percent on the VAT row', () => {
  const rows = [{ label: 'Basic rate', rate: 96.6386 }, { label: 'Less: Discount on Basic price', rate: 0 }, { label: 'Excise duty', rate: 1.8 },
    { label: 'Additional Excise duty', rate: 2 }, { label: 'AID', rate: 4 }, { label: 'VAT', rate: 15.5614 }, { label: 'Landed Rate', rate: 120 }];
  assert.equal(vatPercent(rows, 5), 14.9);
  assert.equal(vatPercent(rows, 0), undefined);
  assert.equal(percentText(14.9), '14.9%');
  assert.equal(percentText(undefined), '');
});

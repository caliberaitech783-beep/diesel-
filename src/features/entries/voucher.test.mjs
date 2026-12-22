import assert from 'node:assert/strict';
import test from 'node:test';
import { accountsAndClose } from './accounts-and-close.mjs';
import { byId } from './catalog.mjs';
import { businessDay } from './entry-rules.mjs';
import { voucherAccounts, voucherLines, voucherTotals } from './voucher.mjs';
import { voucherChoices, voucherWriter } from './voucher-choices.mjs';
import { voucherFields, voucherHeading } from './voucher-fields.mjs';
import { numberLabels } from './doc-strip.mjs';
import { documentModuleCodes } from './document-numbering.mjs';

const day = businessDay();
const payment = { location: 'Jayant OC', voucherType: 'Payment', mode: 'NEFT', bank: 'SBI Current A/c', narration: 'Payment against diesel bill 606189449',
  lines: JSON.stringify([{ side: 'Dr', account: 'GUL PETROLEUM', amount: 5319996 }, { side: 'Cr', account: 'SBI Current A/c', amount: 5319996, bank: 'true' }]) };

test('Voucher sits in Accounts & Billing with its own number series', () => {
  assert.equal(byId.E21.name, 'Voucher');
  assert.equal(byId.E21.maker, 'Accounts Executive');
  assert.equal(numberLabels.E21, 'Voucher No.');
  assert.equal(documentModuleCodes.E21, 'VCH');
});

test('a balanced payment voucher posts on save', () => {
  const result = accountsAndClose.E21(payment);
  assert.deepEqual(result.approvals, []);
  assert.equal(result.total, 5319996);
  assert.equal(result.voucherType, 'Payment');
  assert.deepEqual(result.lines.map(line => line.side), ['Dr', 'Cr']);
});

test('a journal voucher may split one debit across several credits', () => {
  const [a, b, c] = voucherAccounts();
  const lines = [{ side: 'Dr', account: a.name, amount: 1000 }, { side: 'Cr', account: b.name, amount: 600.5 }, { side: 'Cr', account: c.name, amount: 399.5 }];
  const result = accountsAndClose.E21({ location: 'Jayant OC', voucherType: 'Journal', narration: 'Transfer', lines });
  assert.equal(result.total, 1000);
  assert.deepEqual(voucherTotals(voucherLines(lines)), { debit: 1000, credit: 1000, difference: 0 });
});

test('a voucher is refused with the reason when it does not balance or uses an unknown account', () => {
  const rule = data => accountsAndClose.E21({ ...payment, ...data });
  assert.throws(() => rule({ lines: JSON.stringify([{ side: 'Dr', account: 'GUL PETROLEUM', amount: 100 }, { side: 'Cr', account: 'SBI Current A/c', amount: 90, bank: 'true' }]) }),
    /Debit total ₹ 100\.00 and Credit total ₹ 90\.00 differ by ₹ 10\.00/);
  assert.throws(() => rule({ lines: JSON.stringify([{ side: 'Dr', account: 'NOBODY TRADERS', amount: 100 }, { side: 'Cr', account: 'SBI Current A/c', amount: 100, bank: 'true' }]) }),
    /Line 1: NOBODY TRADERS is not in the Account Master/);
  assert.throws(() => rule({ mode: '' }), /Select the Mode/);
  assert.throws(() => rule({ bank: '' }), /Select the Bank/);
  assert.throws(() => rule({ narration: ' ' }), /Enter the narration/);
  assert.throws(() => rule({ lines: JSON.stringify([{ side: 'Cr', account: 'GUL PETROLEUM', amount: 100 }, { side: 'Dr', account: 'SBI Current A/c', amount: 100, bank: 'true' }]) }),
    /A payment voucher debits the party/);
  assert.throws(() => rule({ lines: JSON.stringify([{ side: 'Dr', account: 'GUL PETROLEUM', amount: 100 }]) }), /at least one Dr and one Cr/);
});

test('the form offers the Account Master, banks used before and passed documents for Auto Ref', () => {
  const actor = { site: 'Jayant OC', profile: 'accounts-executive', id: 'Jayant OC-accounts-executive', entrySites: [{ site: 'Jayant OC', name: 'Jayant OC' }] };
  const posted = { id: 'v-1', type: 'E21', site: 'Jayant OC', status: 'Posted', day, data: payment, result: {} };
  const bill = { id: 'b-1', type: 'E8', site: 'Jayant OC', status: 'Posted', day, number: 'CMLL/SBM/JOC/26-27/00001', data: { party: 'GUL PETROLEUM', bill: '606189449' }, result: { pbAmount: 5319996 } };
  const choices = voucherChoices(actor, () => [posted, bill]);
  assert.deepEqual(choices.sites, ['Jayant OC']);
  assert.equal(choices.accounts.length, voucherAccounts().length);
  assert.equal(choices.accounts.find(row => row.name === 'GUL PETROLEUM').balance, 5319996);
  assert.deepEqual(choices.banks, [{ name: 'SBI Current A/c', balance: -5319996 }]);
  assert.equal(choices.refs[0].kind, 'Purchase Bill Pass');
  assert.equal(choices.refs[0].amount, 5319996);
  assert.equal(voucherWriter(actor, 'Jayant OC').site, 'Jayant OC');
  assert.throws(() => voucherWriter(actor, 'Elsewhere'), /Select a Location you pass vouchers for/);

  const html = voucherFields({ ...actor, businessDay: day, voucherChoices: choices }, { id: 'new', day, rev: 0, status: 'Draft', data: {} });
  for (const name of ['location', 'day', 'voucherType', 'autoRef', 'mode', 'bank', 'instrumentNo', 'instrumentDate', 'lines', 'narration', 'attachment'])
    assert.match(html, new RegExp(`name="${name}"`), name);
  assert.match(html, /<option selected>Payment<\/option>/, 'a new voucher starts as a Payment');
  assert.match(html, /Voucher Details[\s\S]*Account Entries[\s\S]*Narration &amp; Attachment/);
  assert.match(html, /form="vch-ref-search"/, 'the Auto Ref search box is not a field of the entry');
  const journal = voucherFields({ ...actor, businessDay: day, voucherChoices: choices }, { id: 'j', day, rev: 1, status: 'Posted', data: { voucherType: 'Journal' } });
  assert.equal((journal.match(/class="vch-field vch-pay" hidden/g) ?? []).length, 4, 'a journal voucher has no Mode, Bank or instrument boxes');
  assert.doesNotMatch(html, /vch-pay" hidden/, 'a payment voucher keeps them');
  // A saved voucher's status shows once, in the bar under the heading, as on the other forms; the number sits in Voucher Details.
  assert.doesNotMatch(voucherHeading({ status: 'Posted', rev: 1 }), /vch-status/);
  assert.match(voucherHeading({ status: 'Draft', rev: 0 }), /<span class="vch-status">Draft<\/span>/);
  assert.match(voucherHeading({ status: 'Draft', rev: 0 }), /Draft/);
});

test('each site books its Inter Unit Transfers against its own branch office account', async () => {
  const { branchAccount } = await import('./branch-vouchers.mjs');
  const { entrySites } = await import('./entry-sites.mjs');
  assert.deepEqual(Object.fromEntries(entrySites.map(row => [row.name, branchAccount(row.name)])), {
    'Jayant OC': 'CMPL BRANCH OFFICE JAYANT OB', 'Sasti OC': 'CMPL BRANCH OFFICE SASTI OB', 'Majri OC': 'CMPL BRANCH OFFICE MAJRI OB',
    'Dhoptala OC (2nd)': 'CMLL BRANCH OFFICE DHOPTALA OB 2ND', 'Gauri Pauni OC (2nd)': 'CMLL BRANCH OFFICE GOURI POUNI OB (2ND)',
    'Lalpeth OC': 'CMPL BRANCH OFFICE LALPETH OB', 'Dudhichua OC': 'CMPL BRANCH OFFICE DUDHICHUA OB', 'Dudhichua East OC': 'CMPL BRANCH OFFICE DUDHICHUA EAST OB' });
  assert.equal(branchAccount('Nowhere OC'), undefined);
});

test('a posted GRN makes the purchase Journal voucher of Example A: inventory Dr, GR/IR cost and freight Cr', async () => {
  const { grnVoucher } = await import('./grn-voucher.mjs');
  // To Pay: 9,000 L received at ₹465.10 and freight ₹16.466 per litre.
  const grn = { id: 'g1', type: 'E7', site: 'Sasti', day, number: 'CMLL/GRN/SCO/26-27/00007',
    data: { receivingSite: 'Sasti', refDocNo: '606197225', transporter: 'RADHA MIRA LOGISTICS(DIESEL)', freightType: 'To Pay' },
    result: { invoiceLitres: 9050, received: 9000, accepted: 9000, value: 4185959.04, freightCost: 148197.5, supplier: 'NAYARA ENERGY LIMITED', vehicle: 'GJ03BZ8343' } };
  const made = grnVoucher(grn);
  assert.deepEqual(made.data.lines.map(line => [line.side, line.account, line.amount]),
    [['Dr', 'INVENTORY DIESEL', 4334156.54], ['Cr', 'GR/IR ACCOUNT COST', 4185959.04], ['Cr', 'GR/IR ACCOUNT FREIGHT', 148197.5]]);
  assert.deepEqual([made.site, made.data.location, made.data.voucherType, made.data.autoRef], ['Sasti', 'Sasti OC', 'Journal', 'CMLL/GRN/SCO/26-27/00007']);
  assert.equal(made.data.narration, 'Being debit towards purchase from Supplier NAYARA ENERGY LIMITED BILL No 606197225 VehicleNo GJ03BZ8343 Transporter RADHA MIRA LOGISTICS(DIESEL) · Dispatched Qty 9,050 L · Received Qty 9,000 L');
  // A voucher saved before the quantities were added shows them once on its page.
  const { voucherFields } = await import('./voucher-fields.mjs');
  const old = { id: 'v1', type: 'E21', rev: 1, status: 'Posted', day, data: { ...made.data, narration: 'Being debit towards purchase' } };
  const html = voucherFields({}, old, [grn]);
  assert.match(html, /data-vch-nar[^>]*>Being debit towards purchase · Dispatched Qty 9,050 L · Received Qty 9,000 L<\/textarea>/);
  assert.ok(!voucherFields({}, { ...old, data: made.data }, [grn]).includes('L · Dispatched Qty'), 'never twice');
  // FOR / To Bill: no freight line. Net received below received: both lines follow the net quantity.
  const forBill = grnVoucher({ ...grn, result: { ...grn.result, freightCost: 0, accepted: 8000 } });
  assert.deepEqual(forBill.data.lines.map(line => [line.account, line.amount]), [['INVENTORY DIESEL', 3720852.48], ['GR/IR ACCOUNT COST', 3720852.48]]);
});

test('the Ledger shows an account\'s opening, every voucher line with its running balance, and closing', async () => {
  const { ledger, ledgerAccountNames } = await import('./ledger.mjs');
  const { ledgerPage } = await import('./ledger-page.mjs');
  const voucher = (day, number, lines, extra = {}) => ({ id: number, type: 'E21', site: 'Jayant', status: 'Posted', day, number, created: day + 'T00:00:00Z', data: { voucherType: 'Journal', location: 'Jayant OC', autoRef: 'REF-' + number, narration: 'N ' + number, lines }, ...extra });
  const vouchers = [
    voucher('2026-11-05', 'CMLL/VCH/JOC/26-27/00001', [{ side: 'Dr', account: 'GR/IR ACCOUNT COST', amount: 500 }, { side: 'Cr', account: 'NAYARA ENERGY LIMITED', amount: 500 }]),
    voucher('2026-12-02', 'CMLL/VCH/JOC/26-27/00002', [{ side: 'Dr', account: 'GR/IR ACCOUNT COST', amount: 1000 }, { side: 'Cr', account: 'nayara energy limited', amount: 1000 }]),
    voucher('2026-12-05', 'CMLL/VCH/JOC/26-27/00003', [{ side: 'Dr', account: 'NAYARA ENERGY LIMITED', amount: 600 }, { side: 'Cr', account: 'SBI Current A/c', amount: 600 }]),
    voucher('2026-12-06', 'CMLL/VCH/JOC/26-27/00004', [{ side: 'Dr', account: 'NAYARA ENERGY LIMITED', amount: 99 }, { side: 'Cr', account: 'SBI Current A/c', amount: 99 }], { status: 'Draft' }),
    voucher('2026-12-20', 'CMLL/VCH/JOC/26-27/00005', [{ side: 'Dr', account: 'NAYARA ENERGY LIMITED', amount: 50 }, { side: 'Cr', account: 'SBI Current A/c', amount: 50 }]),
  ];
  const book = ledger(vouchers, { account: 'NAYARA ENERGY LIMITED', from: '2026-12-01', to: '2026-12-10' });
  assert.equal(book.opening, -500, 'the November bill is the opening balance, a credit');
  assert.deepEqual(book.rows.map(row => [row.number, row.dr, row.cr, row.balance]), [['CMLL/VCH/JOC/26-27/00002', 0, 1000, -1500], ['CMLL/VCH/JOC/26-27/00003', 600, 0, -900]]);
  assert.deepEqual([book.debit, book.credit, book.closing], [600, 1000, -900], 'drafts and vouchers after the To date are left out; names match whatever their case');
  assert.deepEqual(ledgerAccountNames(vouchers), ['GR/IR ACCOUNT COST', 'NAYARA ENERGY LIMITED', 'SBI Current A/c']);
  const html = ledgerPage({ id: 'x', site: 'Jayant', profile: 'accounts-executive' }, vouchers, { account: 'NAYARA ENERGY LIMITED', from: '2026-12-01', to: '2026-12-10', site: 'all' }, { sites: [['Jayant', 'Jayant OC']], today: '2026-12-12' });
  for (const part of ['<h1>Ledger</h1>', 'Opening balance', '500.00 Cr', '1,500.00 Cr', '900.00 Cr', '<a class="record-link" href="/entries/record/CMLL/VCH/JOC/26-27/00003">CMLL/VCH/JOC/26-27/00003</a>', 'REF-CMLL/VCH/JOC/26-27/00002'])
    assert.ok(html.includes(part), part);
  assert.ok(!html.includes(' style='), 'no inline styles');
  assert.match(ledgerPage({ id: 'x', site: 'Jayant' }, vouchers, {}, { sites: [['Jayant', 'Jayant OC']], today: '2026-12-12' }), /Choose an account to see its ledger\./);
});

test('the Account Ledger opens in Reports for whoever sees vouchers, and the Ledger card left the Workspace', async () => {
  const { once } = await import('node:events');
  const { openDieselDatabase } = await import('../../data/database.mjs');
  const { createLocalWorkspace } = await import('../local-workspace/app.mjs');
  const { workspaceFor } = await import('./workspace-map.mjs');
  const db = openDieselDatabase(':memory:'), server = createLocalWorkspace(db).listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const base = 'http://127.0.0.1:' + server.address().port;
    const response = await fetch(base + '/entries/account-ledger');
    assert.equal(response.status, 200);
    assert.match(await response.text(), /<h1>Account Ledger<\/h1>[^]*press Refresh/);
    const old = await fetch(base + '/entries/ledger?account=INVENTORY%20DIESEL', { redirect: 'manual' });
    assert.equal(old.status, 302); assert.match(old.headers.get('location'), /^\/entries\/account-ledger\?account=INVENTORY/);
  } finally { await new Promise(resolve => server.close(resolve)); db.close(); }
  const cards = profile => workspaceFor({ site: 'Jayant', profile, assignments: [{ site: 'Jayant', profile, key: 'Jayant.' + profile }], siteEntryTypes: ['E7', 'E8', 'E21'] })
    .find(category => category.id === 'accounts')?.modules.map(module => module.name) ?? [];
  assert.ok(!cards('entry-5').includes('Ledger'), 'the Workspace no longer has a Ledger card');
});

test('Manual voucher sits after Voucher, posts on save when Debit equals Credit, and shows in the Ledger (in Reports)', async () => {
  const { manualVoucherRule, manualLines, unbalanced } = await import('./manual-voucher.mjs');
  const { manualVoucherFields } = await import('./manual-voucher-fields.mjs');
  const { workspaceFor } = await import('./workspace-map.mjs');
  const { voucherAccounts } = await import('./voucher.mjs');
  const { ledger } = await import('./ledger.mjs');
  const actor = { site: 'Jayant', profile: 'entry-5', assignments: [{ site: 'Jayant', profile: 'entry-5', key: 'Jayant.entry-5' }], siteEntryTypes: ['E8', 'E9', 'E23', 'E21', 'E24'] };
  const names = workspaceFor(actor).find(category => category.id === 'accounts').modules.map(module => module.name);
  assert.deepEqual(names.slice(names.indexOf('Voucher')), ['Voucher', 'Manual voucher']);
  const [a, b, c] = voucherAccounts().map(row => row.name);
  assert.ok(a && b && c, 'the Account Master has ledgers to post to');
  // Two Dr and one Cr: several particulars on each side, quantity optional, no approval.
  const d = { location: 'Jayant OC', voucherType: 'Journal', narration: 'Bill done to Sainik Fuel Station',
    lines: JSON.stringify([{ side: 'Dr', division: 'Jayant OC', account: a, quantity: '120.5', amount: 3000 }, { side: 'Dr', account: b, amount: 1297.81 }, { side: 'Cr', account: c, amount: 4297.81 }]) };
  const result = manualVoucherRule(d);
  assert.deepEqual(result.approvals, [], 'posts on save');
  assert.equal(result.total, 4297.81);
  assert.deepEqual(manualLines(d.lines)[0], { side: 'Dr', division: 'Jayant OC', account: a, quantity: 120.5, amount: 3000 });
  assert.equal('quantity' in manualLines(d.lines)[1], false, 'an empty quantity is left out');
  assert.throws(() => manualVoucherRule({ ...d, lines: JSON.stringify([{ side: 'Dr', account: a, amount: 100 }, { side: 'Cr', account: c, amount: 90 }]) }),
    new RegExp('^Error: ' + unbalanced + ': Debit ₹ 100.00, Credit ₹ 90.00 \\(difference ₹ 10.00\\)'));
  assert.equal(unbalanced, 'Debit & Credit site are not matching');
  assert.throws(() => manualVoucherRule({ ...d, lines: JSON.stringify([{ side: 'Dr', account: 'NOT A LEDGER', amount: 10 }, { side: 'Cr', account: c, amount: 10 }]) }), /NOT A LEDGER is not in the Account Master/);
  assert.throws(() => manualVoucherRule({ ...d, lines: JSON.stringify([{ side: 'Dr', account: a, amount: 10 }, { side: 'Dr', account: b, amount: 10 }]) }), /at least one Dr and one Cr/);
  // A posted manual voucher moves the ledgers.
  const book = ledger([{ id: 'm1', type: 'E24', status: 'Posted', day: '2026-12-22', number: 'CMLL/MVH/JOC/26-27/00001', data: { ...d, lines: result.lines } }], { account: c, from: '2026-12-01', to: '2026-12-31' });
  assert.deepEqual([book.credit, book.closing], [4297.81, -4297.81]);
  const { accountLedger } = await import('./account-ledger.mjs');
  const report = accountLedger([{ id: 'm1', type: 'E24', status: 'Posted', day: '2026-12-22', number: 'CMLL/MVH/JOC/26-27/00001', data: { ...d, lines: result.lines } }], { accounts: [c], from: '2026-12-01', to: '2026-12-31' });
  assert.equal(JSON.stringify(report).includes('4297.81'), true, 'the Account Ledger in Reports shows the manual voucher');
  // The form: header as the ERP's VOUCHER screen, the Quantity column, and the not-matching pop-up.
  const html = manualVoucherFields({ ...actor, businessDay: '2026-12-22', voucherChoices: { sites: ['Jayant OC'], accounts: [], banks: [] } }, { day: '2026-12-22', data: {} });
  for (const label of ['Location', 'Voucher Date', 'Doc Type', 'Voucher No', 'Auto Ref', 'Mode', 'Bank', 'DD / Ch No', 'Remark', 'Common Narration']) assert.match(html, new RegExp('<label>' + label));
  assert.match(html, /<th>Dr \/ Cr<\/th><th>Division<\/th><th>Particulars<\/th><th class="n">Balance<\/th><th class="n">Quantity<\/th><th class="n">Dr \(Rs\.\)<\/th><th class="n">Cr \(Rs\.\)<\/th>/);
  assert.match(html, /<dialog class="mvh-pop" data-mvh-pop[^>]*><h2 id="mvh-pop-title">Debit &amp; Credit site are not matching<\/h2>/);
});

test('a passed Purchase Bill makes one ERP purchase voucher with its TDS lines on it', async () => {
  const { billVouchers, tdsAccount } = await import('./bill-vouchers.mjs');
  // The ERP's bill: 35,000 L @ ₹96.64; GRN put ₹41,90,400.70 in GR/IR; bill ₹41,99,999 after a round off; TDS 194Q ₹3,382.
  const grn = { id: 'g9', type: 'E7', site: 'Dhoptala', number: 'CMLL/GRN/DOT/26-27/00011', status: 'Posted', data: { materials: [{ material: '19726 · Diesel (HSD BS VI)' }] },
    result: { received: 35000, accepted: 35000, value: 4190400.7 } };
  const bill = { id: 'b9', type: 'E8', site: 'Dhoptala', number: 'CMLL/SBM/DOT/26-27/00004', status: 'Posted', day: '2026-12-08',
    data: { location: 'Dhoptala OC (2nd)', party: 'RELIANCE INDUSTRIES LTD(BG)', bill: '2410016406', billDate: '2026-12-05', passDate: '2026-12-09', grn: 'g9', tdsNature: 'TDS ON PURCHASE · 194Q' },
    result: { pbAmount: 4199999, roundOff: -1.4, challanQty: 35000, materialTotal: 3382400, tds: 3382 } };
  const made = billVouchers(bill, grn, []);
  assert.deepEqual(made.purchase.data.lines.map(line => [line.side, line.account, line.amount]), [['Cr', 'RELIANCE INDUSTRIES LTD(BG)', 4199999],
    ['Dr', 'GR/IR ACCOUNT COST', 4190400.7], ['Dr', 'PRICE DIFFERENCE A/C', 9599.7], ['Cr', 'ROUND OFF ACCOUNT', 1.4],
    ['Dr', 'RELIANCE INDUSTRIES LTD(BG)', 3382], ['Cr', 'TDS 194Q PURCHASE OF GOODS PAYABLE', 3382]]);
  assert.equal(made.tds, undefined, 'no second voucher');
  assert.equal(made.purchase.result.total, 4203382.4);
  const side = (lines, which) => lines.filter(line => line.side === which).reduce((sum, line) => sum + line.amount, 0);
  assert.equal(Math.round(side(made.purchase.data.lines, 'Dr') * 100), Math.round(side(made.purchase.data.lines, 'Cr') * 100), 'the purchase voucher balances');
  assert.deepEqual([made.purchase.day, made.purchase.data.voucherType, made.purchase.data.autoRef, made.purchase.data.bill], ['2026-12-09', 'Journal', 'CMLL/SBM/DOT/26-27/00004', 'b9']);
  assert.equal(made.purchase.data.narration, 'Being the Amt credited towards purchase of DIESEL (HSD BS VI) for Qty 35000.000 @ 96.64 per LITER as per Bill No. 2410016406 Dt 05-12-2026 · Purchase Bill CMLL/SBM/DOT/26-27/00004 · GRN CMLL/GRN/DOT/26-27/00011 · Being amount debited towards TDS ₹ 3382.00 on Bill No 2410016406');
  // A bill below the GRN value credits the price difference; no TDS, no TDS voucher; the GRN's own posted voucher sets GR/IR.
  const lower = billVouchers({ ...bill, result: { ...bill.result, pbAmount: 4180000, roundOff: 0, tds: 0 } }, grn,
    [{ type: 'E21', status: 'Posted', data: { grn: 'g9', lines: [{ side: 'Cr', account: 'GR/IR ACCOUNT COST', amount: 4190000 }] } }]);
  assert.deepEqual(lower.purchase.data.lines.map(line => [line.side, line.account, line.amount]), [['Cr', 'RELIANCE INDUSTRIES LTD(BG)', 4180000], ['Dr', 'GR/IR ACCOUNT COST', 4190000], ['Cr', 'PRICE DIFFERENCE A/C', 10000]]);
  assert.equal(lower.tds, undefined);
  assert.equal(tdsAccount('NO TDS'), undefined);
  assert.equal(tdsAccount('TDS ON CONTRACT · 194C', [{ name: 'TDS 194C CONTRACTOR PAYABLE' }]), 'TDS 194C CONTRACTOR PAYABLE');
});

test('Purchase Bills passed before automatic vouchers get them once, on their pass date, with the numbers kept on the bill', async () => {
  const { openDieselDatabase } = await import('../../data/database.mjs');
  const { createEntryStore } = await import('./entry-store.mjs');
  const db = openDieselDatabase(':memory:');
  createEntryStore(db);
  const put = doc => db.prepare('INSERT INTO entry_review_docs(id,document) VALUES(?,?)').run(doc.id, JSON.stringify(doc));
  put({ id: 'g1', type: 'E7', site: 'Jayant', status: 'Posted', rev: 2, day: '2026-12-01', number: 'CMLL/GRN/JOC/26-27/00002', data: {}, result: { received: 10000, accepted: 10000, value: 950000 } });
  put({ id: 'b1', type: 'E8', site: 'Jayant', status: 'Posted', rev: 2, day: '2026-12-02', number: 'CMLL/SBM/JOC/26-27/00001',
    data: { location: 'Jayant OC', party: 'SANA PETROLEUM', bill: '7788', billDate: '2026-12-01', passDate: '2026-12-03', grn: 'g1', tdsNature: 'TDS ON PURCHASE · 194Q' },
    result: { pbAmount: 951000, roundOff: 0, challanQty: 10000, materialTotal: 900000, tds: 900 } });
  const store = createEntryStore(db);
  const every = store.everyEntry(), bill = every.find(row => row.id === 'b1'), vouchers = every.filter(row => row.type === 'E21');
  assert.equal(vouchers.length, 2, 'the earlier GRN gets its voucher too, then the bill its one');
  assert.ok(every.find(row => row.id === 'g1').result.voucher.number, 'the GRN keeps its voucher number');
  assert.ok(bill.result.voucher.number && !bill.result.tdsVoucher, 'the bill keeps its one voucher number');
  const purchase = vouchers.find(row => row.id === bill.result.voucher.id);
  assert.deepEqual([purchase.day, purchase.status, purchase.data.autoRef], ['2026-12-03', 'Posted', 'CMLL/SBM/JOC/26-27/00001']);
  assert.ok(purchase.data.lines.some(line => line.account === 'TDS 194Q PURCHASE OF GOODS PAYABLE' && line.amount === 900), 'TDS is on it');
  assert.match(purchase.number, /VCH/, 'the existing Voucher series');
  createEntryStore(db);
  assert.equal(createEntryStore(db).everyEntry().filter(row => row.type === 'E21').length, 2, 'made once only');
});

test('a posted Stock Journal makes its Journal voucher: excess Inventory Dr / Consumption Cr, shortage the other way', async () => {
  const { stockJournalVoucher } = await import('./journal-voucher.mjs');
  const journal = { id: 'sj1', type: 'E22', site: 'Jayant', day: '2026-12-10', number: 'CMLL/SJ/JOC/26-27/00004', data: { location: 'Jayant OC', remarks: 'Dip check' },
    result: { adjustment: 'Increase', litres: 6, rate: 90.42, amount: 542.52 } };
  const excess = stockJournalVoucher(journal);
  assert.deepEqual(excess.data.lines.map(line => [line.side, line.account, line.amount]), [['Dr', 'INVENTORY DIESEL', 542.52], ['Cr', 'CONSUMPTION DIESEL', 542.52]]);
  assert.deepEqual([excess.day, excess.data.voucherType, excess.data.autoRef, excess.data.journal], ['2026-12-10', 'Journal', 'CMLL/SJ/JOC/26-27/00004', 'sj1']);
  assert.match(excess.data.narration, /^Being debited towards StockJournal No CMLL\/SJ\/JOC\/26-27\/00004 · excess of 6 L · Dip check$/);
  const short = stockJournalVoucher({ ...journal, result: { ...journal.result, adjustment: 'Decrease' } });
  assert.deepEqual(short.data.lines.map(line => [line.side, line.account]), [['Dr', 'CONSUMPTION DIESEL'], ['Cr', 'INVENTORY DIESEL']]);
  assert.equal(stockJournalVoucher({ ...journal, result: { ...journal.result, amount: 0 } }).missing, 'the Stock Journal has no amount');
});

test('every voucher\'s account entries show a Location column between Dr / Cr and Account Head', () => {
  const lines = [{ side: 'Dr', account: 'INVENTORY DIESEL', amount: 100 }, { side: 'Cr', account: 'GR/IR CLEARING', amount: 100 }];
  const html = voucherFields({ site: 'Jayant OC', businessDay: '2026-12-15', voucherChoices: { sites: ['Jayant OC'], accounts: [], banks: [], refs: [] } }, { id: 'v', day: '2026-12-15', rev: 1, status: 'Posted', data: { location: 'Jayant OC', voucherType: 'Journal', lines } });
  assert.match(html, /<th>Dr \/ Cr<\/th><th>Location<\/th><th>Account Head<\/th>/);
  assert.equal(html.match(/<td class="loc" data-vch-loc>Jayant OC<\/td><td>(INVENTORY DIESEL|GR\/IR CLEARING)<\/td>/g).length, 2);
  assert.doesNotMatch(html, /<th>Account<\/th>/);
  assert.match(html, /<tfoot><tr><td colspan="5">Total/);
});

test('a Purchase Bill passed with a separate TDS voucher gets it merged into its one voucher, once', async () => {
  const { openDieselDatabase } = await import('../../data/database.mjs');
  const { createEntryStore } = await import('./entry-store.mjs');
  const db = openDieselDatabase(':memory:');
  createEntryStore(db);
  const put = doc => db.prepare('INSERT INTO entry_review_docs(id,document) VALUES(?,?)').run(doc.id, JSON.stringify(doc));
  const lines = [{ side: 'Cr', account: 'RELIANCE', amount: 100 }, { side: 'Dr', account: 'GR/IR ACCOUNT COST', amount: 100 }];
  put({ id: 'v1', type: 'E21', site: 'Majri', status: 'Posted', rev: 1, day: '2026-12-15', number: 'CMLL/VCH/MOB/26-27/00016', data: { narration: 'Purchase', lines }, result: { lines, total: 100 } });
  const tdsLines = [{ side: 'Dr', account: 'RELIANCE', amount: 2 }, { side: 'Cr', account: 'TDS 194Q PURCHASE OF GOODS PAYABLE', amount: 2 }];
  put({ id: 'v2', type: 'E21', site: 'Majri', status: 'Posted', rev: 1, day: '2026-12-15', number: 'CMLL/VCH/MOB/26-27/00017', data: { narration: 'TDS', lines: tdsLines }, result: { lines: tdsLines, total: 2 } });
  put({ id: 'b1', type: 'E8', site: 'Majri', status: 'Posted', rev: 1, day: '2026-12-15', number: 'CMLL/SBM/MOB/26-27/00004', data: { location: 'CMPL Nagpur' },
    result: { voucher: { id: 'v1', number: 'CMLL/VCH/MOB/26-27/00016' }, tdsVoucher: { id: 'v2', number: 'CMLL/VCH/MOB/26-27/00017' } } });
  createEntryStore(db);
  const every = createEntryStore(db).everyEntry(), one = every.find(row => row.id === 'v1'), old = every.find(row => row.id === 'v2'), bill = every.find(row => row.id === 'b1');
  assert.deepEqual(one.data.lines.map(line => line.account), ['RELIANCE', 'GR/IR ACCOUNT COST', 'RELIANCE', 'TDS 194Q PURCHASE OF GOODS PAYABLE']);
  assert.deepEqual([one.result.total, one.data.narration, old.status, bill.result.tdsVoucher], [102, 'Purchase · TDS', 'Superseded', undefined]);
});

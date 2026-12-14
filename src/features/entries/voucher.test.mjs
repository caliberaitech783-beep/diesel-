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
  assert.match(voucherHeading({ status: 'Posted', rev: 1 }), /Voucher <span class="vch-status saved">Saved/);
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
    result: { received: 9000, accepted: 9000, value: 4185959.04, freightCost: 148197.5, supplier: 'NAYARA ENERGY LIMITED', vehicle: 'GJ03BZ8343' } };
  const made = grnVoucher(grn);
  assert.deepEqual(made.data.lines.map(line => [line.side, line.account, line.amount]),
    [['Dr', 'INVENTORY DIESEL', 4334156.54], ['Cr', 'GR/IR ACCOUNT COST', 4185959.04], ['Cr', 'GR/IR ACCOUNT FREIGHT', 148197.5]]);
  assert.deepEqual([made.site, made.data.location, made.data.voucherType, made.data.autoRef], ['Sasti', 'Sasti OC', 'Journal', 'CMLL/GRN/SCO/26-27/00007']);
  assert.equal(made.data.narration, 'Being debit towards purchase from Supplier NAYARA ENERGY LIMITED BILL No 606197225 VehicleNo GJ03BZ8343 Transporter RADHA MIRA LOGISTICS(DIESEL)');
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

test('the Ledger opens for whoever sees the Voucher register, and its card shows only to them', async () => {
  const { once } = await import('node:events');
  const { openDieselDatabase } = await import('../../data/database.mjs');
  const { createLocalWorkspace } = await import('../local-workspace/app.mjs');
  const { workspaceFor } = await import('./workspace-map.mjs');
  // The local workspace assigns no entries by role, as on a login that sees every register: the Ledger opens.
  const db = openDieselDatabase(':memory:'), server = createLocalWorkspace(db).listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/entries/ledger');
    assert.equal(response.status, 200);
    assert.match(await response.text(), /<h1>Ledger<\/h1>[^]*Choose an account to see its ledger\./);
  } finally { await new Promise(resolve => server.close(resolve)); db.close(); }
  // Where entries are assigned by role, a role without vouchers has no Ledger card, and an Accounts role has it.
  const cards = profile => workspaceFor({ site: 'Jayant', profile, assignments: [{ site: 'Jayant', profile, key: 'Jayant.' + profile }], siteEntryTypes: ['E7', 'E8', 'E21'] })
    .find(category => category.id === 'accounts')?.modules.map(module => module.name) ?? [];
  assert.ok(cards('entry-5').includes('Ledger'), 'Accounts Executive sees the Ledger');
  assert.ok(!cards('entry-9').includes('Ledger'), 'Site Store does not');
});

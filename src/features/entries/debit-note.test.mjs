import test from 'node:test';
import assert from 'node:assert/strict';
import { debitNoteRule } from './debit-note.mjs';
import { debitNoteFigures, rupeesInWords } from './assets/debit-note-figures.js';
import { debitNoteFields, debitNoteHeading } from './debit-note-fields.mjs';
import { byId } from './catalog.mjs';
import { documentModuleCode } from './document-numbering.mjs';

const lines = [{ description: 'TRANSPORTATION', sac: '996511', qty: 92, unit: 'LITER', rate: 4.25 }];

test('a debit note works IGST between states and CGST + SGST within one, rounds off and says the amount in words', () => {
  const inter = debitNoteFigures(lines, { gstRate: 18, transType: 'GST Inter State' });
  assert.deepEqual([inter.taxable, inter.igst, inter.cgst, inter.roundOff, inter.amount], [391, 70.38, 0, -0.38, 461]);
  const intra = debitNoteFigures(lines, { gstRate: 18, transType: 'GST Intra State' });
  assert.deepEqual([intra.cgst, intra.sgst, intra.igst, intra.amount], [35.19, 35.19, 0, 461]);
  assert.equal(rupeesInWords(461), 'Rupees Four Hundred Sixty One Only');
  assert.equal(rupeesInWords(12345678), 'Rupees One Crore Twenty Three Lakh Forty Five Thousand Six Hundred Seventy Eight Only');
});

test('the Debit note rule refuses what is missing and saves the worked figures', () => {
  const d = { location: 'CMPL Nagpur', party: 'ASHOK ROADWAYS', transType: 'GST Inter State', reason: '07-Others', gstRate: '18', lines: JSON.stringify(lines) };
  const result = debitNoteRule(d);
  assert.deepEqual([result.amount, result.igst, result.taxable, result.words], [461, 70.38, 391, 'Rupees Four Hundred Sixty One Only']);
  assert.throws(() => debitNoteRule({ ...d, lines: '[]' }), /at least one item line/);
  assert.throws(() => debitNoteRule({ ...d, gstRate: '7' }), /GST rate/);
  assert.throws(() => debitNoteRule({ ...d, lines: JSON.stringify([{ description: 'X', qty: 1, rate: 0 }]) }), /rate more than zero/);
  assert.throws(() => debitNoteRule({ ...d, refNo: 'GRN-1' }), /reference module/);
});

test('the Debit note is its own module, and the old Debit note and freight bill is now the Freight bill', () => {
  assert.equal(byId.E23.name, 'Debit note');
  assert.equal(byId.E9.name, 'Freight bill');
  assert.equal(documentModuleCode('E23'), 'DBN');
  const html = debitNoteFields({ businessDay: '2026-12-17', debitNoteChoices: { sites: ['CMPL Nagpur'], refs: [] } }, { day: '2026-12-17', rev: 0, data: {} });
  for (const part of ['Debit note information', 'Reference details', 'Item details', 'Amount and GST', 'name="transType"', 'name="reason"', 'name="refModule"', 'name="gstRate"', 'data-dn-add', 'Debit note amount', '07-Others'])
    assert.ok(html.includes(part), part);
  assert.doesNotMatch(html, /\sstyle=|\son[a-z]+=/, 'no inline styles or handlers');
  assert.match(debitNoteHeading({ rev: 0, data: {} }), /DEBIT NOTE/);
  assert.match(debitNoteHeading({ rev: 1, number: 'CMLL/DBN/JOC/26-27/00001', status: 'Posted', data: {} }), /CMLL\/DBN\/JOC\/26-27\/00001/);
});

test('saving a debit note posts its Debit Note voucher: party Dr, freight Cr, IGST INPUT Cr, round off — and the note shows the voucher number', async t => {
  const { randomUUID } = await import('node:crypto');
  const { openDieselDatabase } = await import('../../data/database.mjs');
  const { createEntryStore } = await import('./entry-store.mjs');
  const { roleKey } = await import('./review-masters.mjs');
  const { businessDay } = await import('./entry-rules.mjs');
  const { accountVendors } = await import('./account-vendors.mjs');
  const db = openDieselDatabase(':memory:'), store = createEntryStore(db); t.after(() => db.close());
  const day = businessDay(), party = accountVendors[0].name;
  const actor = { id: 'Jayant-' + roleKey('Accounts Executive'), profile: roleKey('Accounts Executive'), site: 'Jayant', requestedBy: 'AE User', businessDay: day };
  const note = store.write(randomUUID(), actor, { type: 'E23', action: 'Submit', rev: 0, day, data: { location: 'CMPL Jayant', party, transType: 'GST Inter State', reason: '07-Others',
    refModule: 'Freight Advice', refNo: 'CMLL/DNF/JOC/26-27/00137', gstRate: '18', lines: JSON.stringify([{ description: 'TRANSPORTATION', qty: '1', unit: 'TRIP', rate: '1172' }]) } });
  assert.equal(note.status, 'Posted');
  assert.match(note.result.voucher.number, /VCH/);
  const voucher = store.list('Jayant').find(row => row.id === note.result.voucher.id);
  assert.deepEqual([voucher.type, voucher.status, voucher.data.voucherType, voucher.data.autoRef], ['E21', 'Posted', 'Debit Note', note.number]);
  assert.deepEqual(voucher.result.lines, [{ side: 'Dr', account: party, amount: 1383 }, { side: 'Cr', account: 'FREIGHT EXPENSES', amount: 1172 },
    { side: 'Cr', account: 'IGST INPUT', amount: 210.96 }, { side: 'Cr', account: 'ROUND OFF ACCOUNT', amount: 0.04 }]);
  assert.match(voucher.data.narration, /^Being amount debited against reason 07-Others · Freight Advice CMLL\/DNF\/JOC\/26-27\/00137/);
  assert.throws(() => store.write(randomUUID(), actor, { type: 'E23', action: 'Submit', rev: 0, day, data: { location: 'CMPL Jayant', party, transType: 'GST Intra State', reason: '07-Others', gstRate: '5', creditAccount: 'NO SUCH ACCOUNT', lines: JSON.stringify([{ description: 'X', qty: '1', rate: '10' }]) } }), /not in the Account Master/);
});

test('amounts in words carry their paise', () => {
  assert.equal(rupeesInWords(62529.5), 'Rupees Sixty Two Thousand Five Hundred Twenty Nine and Fifty Paise Only');
});

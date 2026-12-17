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

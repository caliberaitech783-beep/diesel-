import assert from 'node:assert/strict';
import test from 'node:test';
import { relatedDocuments, documentReferences, documentChain } from './document-references.mjs';

const doc = (id, type, number, day, data = {}, status = 'Posted') => ({ id, type, number, day, data, status });
const indent = doc('i', 'E1', 'CMLL/IND/JOC/26-27/00001', '2026-12-01');
const po = doc('p', 'E2', 'CMLL/PO/JOC/26-27/00001', '2026-12-02', { indent: 'i' });
const ds = doc('d', 'E4', 'CMLL/DS/JOC/26-27/00001', '2026-12-03', { po: 'p' });
const mi = doc('m', 'E18', 'CMLL/MTI/JOC/26-27/00001', '2026-12-04', { ds: 'd' });
const grn = doc('g', 'E7', 'CMLL/GRN/JOC/26-27/00001', '2026-12-04', { materialIn: 'CMLL/MTI/JOC/26-27/00001' });
const bill = doc('b', 'E8', 'CMLL/SBM/JOC/26-27/00001', '2026-12-05', { grn: 'g' });
const pay = doc('y', 'E3', 'CMLL/PAY/JOC/26-27/00001', '2026-12-06', { references: JSON.stringify([{ reference: 'CMLL/SBM/JOC/26-27/00001', kind: 'Bill', amount: 5 }]) });
const other = doc('o', 'E2', 'CMLL/PO/JOC/26-27/00002', '2026-12-02', { indent: 'zz' });
const draft = doc('x', 'E4', undefined, '2026-12-03', { po: 'p' }, 'Draft');
const all = [indent, po, ds, mi, grn, bill, pay, other, draft];

test('a GRN shows every earlier stage it came from and every later stage made from it, in chain order', () => {
  assert.deepEqual(relatedDocuments(grn, all).map(row => row.type), ['E1', 'E2', 'E4', 'E18', 'E8', 'E3']);
});

test('an indent shows the whole chain built on it, and unrelated or unnumbered drafts are left out', () => {
  assert.deepEqual(relatedDocuments(indent, all).map(row => row.id), ['p', 'd', 'm', 'g', 'b', 'y']);
  const html = documentReferences(po, all);
  assert.match(html, /<h2>Document Reference<\/h2>/);
  assert.match(html, /<tr class="self"><td>Purchase order<\/td>\s*<td><span class="doc-ref-no">CMLL\/PO\/JOC\/26-27\/00001<\/span> <small>\(this document\)<\/small>/);
  assert.ok(html.indexOf('CMLL/IND/JOC') < html.indexOf('CMLL/PO/JOC/26-27/00001') && html.indexOf('CMLL/PO/JOC/26-27/00001') < html.indexOf('CMLL/GRN'), 'earlier stages above, later below');
  assert.doesNotMatch(html, /00002/);
  assert.equal(documentReferences(other, all), '', 'nothing is shown when a document has no related documents');
});

test('a saved record opens with its linked documents strip: one step per stage, each a link, this document marked', () => {
  const html = documentChain(grn, all);
  assert.match(html, /^<nav class="doc-chain" aria-label="Linked documents">/);
  assert.deepEqual([...html.matchAll(/<small>([^<]+)<\/small>/g)].map(match => match[1]), ['Indent', 'PO', 'Schedule', 'Material In', 'GRN', 'Bill', 'Payment']);
  assert.match(html, /<li class="self"><small>GRN<\/small><b aria-current="page">CMLL\/GRN\/JOC\/26-27\/00001<\/b><\/li>/);
  assert.match(html, /<a href="\/entries\/record\/p">CMLL\/PO\/JOC\/26-27\/00001<\/a>/);
  assert.doesNotMatch(html, /00002/);
  assert.equal(documentChain(other, all), '', 'no strip when nothing is linked');
});

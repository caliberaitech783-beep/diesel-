import assert from 'node:assert/strict';
import test from 'node:test';
import { docStrip, withDocStrip } from './doc-strip.mjs';

const text = html => html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

test('a new entry shows its number comes on saving, and no date or maker yet', () => {
  assert.equal(text(docStrip({ type: 'E7', rev: 0, created: '2026-12-09T05:00:00Z' })), 'GRN No. Auto-generated On save Created On — Created By —');
});

test('a saved entry shows its number, when it was created and by whom, in the same order on every form', () => {
  const doc = { type: 'E2', rev: 2, number: 'CMLL/JOC/PO/26-27/001', created: '2026-12-09T05:00:00Z', createdBy: 'Rahul Patil' };
  // The number of the document being viewed is marked Viewing and stands out in dark yellow.
  assert.match(docStrip(doc), /<div class="doc-here"><span>P\.O\. No\.<em class="doc-viewing">Viewing<\/em><\/span>/);
  assert.equal(text(docStrip(doc)), 'P.O. No. Viewing CMLL/JOC/PO/26-27/001 Created On 09-12-2026 10:30 AM Created By Rahul Patil');
  assert.equal(text(docStrip({ ...doc, type: 'E16', number: '' })), 'Entry No. Auto-generated On submit Created On 09-12-2026 10:30 AM Created By Rahul Patil');
});

test('extra numbers follow the three, and the strip sits beside the form heading', () => {
  const html = withDocStrip('<h1>Inter Unit Transfer</h1>', { type: 'E19', rev: 1, number: 'CMLL/JOC/IUT/26-27/004', created: '2026-12-09T05:00:00Z', createdBy: 'A' },
    { extra: [['Transfer Challan No.', 'TC/7', ''], ['Receive No.', '', '']] });
  assert.match(html, /^<div class="doc-head"><h1>Inter Unit Transfer<\/h1><div class="doc-strip"/);
  assert.match(text(html), /Request No\. .* Created On .* Created By A Transfer Challan No\. TC\/7 Receive No\. Not yet$/);
});

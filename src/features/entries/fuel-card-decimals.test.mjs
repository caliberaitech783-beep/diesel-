import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { cardView, cardsList, postedCards } from './fuel-cards.mjs';
import { createStockCardAi } from './stock-card-ai.mjs';

// The sheet checks of Scan & Review, run from the page's own script with the figures of one card.
async function sheetChecks(figures, quantities) {
  const source = await readFile(new URL('./assets/fuel-issue-register.js', import.meta.url), 'utf8');
  const part = (from, to) => source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from)));
  const boxes = {}, $ = id => boxes[id] ??= { value: String(figures[id] ?? ''), textContent: '', innerHTML: '', querySelectorAll: () => [] };
  new Function('$', 'R', 'ACC', 'SHEET_OVR', 'reasonOptions', 'renderDocs', 'posted', 'LEFT',
    part('const num = v', '\n') + '\n' + part('const fmt = (v', '\n') + '\n' + part('const lit = v', '\n') + '\n' + part('function summary()', '\n}\n') + '\n}\nsummary();')(
    $, quantities.map(qty => ({ qty: String(qty) })), {}, [], () => '', () => {}, false, {});
  return boxes;
}
const card = { h_mo: 776377.89, h_mc: 786740.43, h_op: 7564.32, h_rc: 6932.5, h_is: 10362.54, h_bal: 4134.28 };

test('Scan & Review shows the pump meter, issued and entry totals with their decimals', async () => {
  const short = await sheetChecks(card, [10000, 360]);
  for (const part of ['<b>10,362.54 L</b><small>✓ Matches', '<b>10,360.00 L</b><small>≠ Issued as written (10,362.54 L) · diff -2.54', '<b>-2.54 L</b>', '<b>14,496.82</b>'])
    assert.ok(short.checks.innerHTML.includes(part), part);
  assert.ok(short.footSum.innerHTML.includes('Issued <b>10,360.00 L</b>'));
  assert.equal(short.totQty.textContent, '10,360.00');
  const exact = await sheetChecks(card, [10000.5, 362.04]);
  assert.ok(exact.checks.innerHTML.includes('Entries total vs pump meter</span><b>0.00 L</b>'), 'no -0.00');
  assert.equal(exact.checks.innerHTML.split('✓ Matches').length - 1, 4);
});

test('a posted stock card shows its litres with their decimals', () => {
  const doc = (id, vehicle, litres) => ({ id, type: 'E11', status: 'Posted', day: '2026-12-25', created: '2026-12-25T10:00:00.000Z', number: 'CMLL/VFI/DHO/26-27/0000' + id,
    data: { vehicle, litres, shift: 'Morning', location: 'Dhoptala OC (2nd)', register: JSON.stringify({ ref: 'r1', bowser: 'T42', issuedHsd: 937.78 }) } });
  const rows = [doc('1', 'VPC-42', 508.61), doc('2', 'VPC-95', 429.17)], cards = postedCards(rows), page = cardView(cards[0]);
  for (const part of ['508.61', '429.17', '937.78 L']) assert.ok(page.includes(part), part);
  assert.ok(cardsList(cards).includes('937.78'));
});

test('the reader is told that a colon in a figure is its decimal point', async () => {
  let asked = '';
  const send = async (_url, options) => { asked = options.body; return { ok: false }; };
  await createStockCardAi({ key: 'k', send }).read([Buffer.from('%PDF-1.4')]);
  assert.match(asked, /508:61 means 508\.61/);
});

// A paid Payment Advice as a PDF, in the company's printed Payment Advice layout: letterhead, advice number and date,
// the request to the Accounts HOD, the reference rows, the totals with the party's Diesel ledger balance, narration and
// the party's bank details.
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { letterheadPainter } from '../entries/letterhead.mjs';
import { formatIndentNumber } from '../entries/indent-details.mjs';
import { rupeesInWords } from '../entries/assets/purchase-order-totals.js';
import { paymentAllocations } from './payment-references.mjs';

const latin = value => String(value ?? '').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/₹/g, 'Rs.').replace(/[^\x20-\x7e\xa0-\xff]/g, '?');
const plain = value => Number(value ?? 0).toFixed(2);
const dmy = value => value ? String(value).slice(0, 10).split('-').reverse().join('-') : '';
const cents = value => Math.round((Number(value) + Number.EPSILON) * 100) / 100;

// The party's balance in Diesel's books: every posted voucher line on the party's ledger, Dr less Cr.
export function dieselLedgerBalance(rows, party) {
  const name = String(party ?? '').trim().toUpperCase();
  let balance = 0;
  for (const row of rows) {
    if (row.type !== 'E21' || row.status !== 'Posted') continue;
    for (const line of row.result?.lines ?? row.data?.lines ?? []) {
      if (String(line.account ?? '').trim().toUpperCase() !== name) continue;
      balance += (line.side === 'Cr' ? -1 : 1) * (Number(line.amount) || 0);
    }
  }
  balance = cents(balance);
  return { amount: Math.abs(balance), side: balance < 0 ? 'Cr' : 'Dr' };
}

export async function paymentAdvicePdf(doc, { rows = [], references = new Map(), bank = {}, location = '', ledgerBalance = null } = {}) {
  const d = doc.data ?? {}, r = doc.result ?? {};
  const pdf = await PDFDocument.create(), regular = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.08, 0.1, 0.14), line = rgb(0.35, 0.38, 0.42), left = 40, right = 555;
  const letterhead = await letterheadPainter(pdf, { regular, bold, ink, line, left, right });
  const page = pdf.addPage([595.28, 841.89]);
  const text = (value, x, y, size = 9, font = regular) => page.drawText(latin(value), { x, y, size, font, color: ink });
  const rightText = (value, x, y, size = 9, font = regular) => { const v = latin(value); page.drawText(v, { x: x - font.widthOfTextAtSize(v, size), y, size, font, color: ink }); };
  const hline = (y, from = left, to = right) => page.drawLine({ start: { x: from, y }, end: { x: to, y }, thickness: 0.8, color: line });
  const vline = (x, top, bottom) => page.drawLine({ start: { x, y: top }, end: { x, y: bottom }, thickness: 0.8, color: line });
  // Wraps a paragraph to the width; returns the y under it.
  const paragraph = (value, x, y, width, size = 9, font = regular, gap = 12) => {
    let row = '';
    for (const word of latin(value).split(/\s+/)) {
      const next = row ? row + ' ' + word : word;
      if (font.widthOfTextAtSize(next, size) > width && row) { text(row, x, y, size, font); y -= gap; row = word; } else row = next;
    }
    if (row) { text(row, x, y, size, font); y -= gap; }
    return y;
  };

  let y = letterhead(page, 815);
  rightText('Page No. :  1 / 1', right, y + 8, 8.5);
  y -= 14;
  const title = 'Payment Advice';
  text(title, (left + right) / 2 - bold.widthOfTextAtSize(title, 13) / 2, y, 13, bold); y -= 20;
  text('Advice No :', left, y, 9, bold); text(formatIndentNumber(doc.number || ''), left + 62, y, 9, bold);
  text('Date :', 420, y, 9, bold); text(dmy(doc.day), 455, y, 9, bold); y -= 30;
  text('To', left, y, 9, bold); y -= 12;
  text('HOD', left + 18, y, 9, bold); y -= 11;
  text('Account Department', left + 18, y, 9, bold); y -= 13;
  text('From :', left, y, 9, bold); text([location || d.location, doc.site].filter(Boolean).join(', '), left + 36, y); y -= 24;

  const party = r.supplier ?? d.party ?? '', net = cents(r.net ?? r.amount ?? 0), gross = cents(r.amount ?? 0), tds = cents(r.tds ?? 0);
  const allocations = paymentAllocations(doc);
  const onAccount = !allocations.length || allocations.every(row => row.kind === 'Account');
  text('Subject :', left, y, 9, bold); text('Payment Request', left + 46, y); y -= 14;
  y = paragraph('Please arrange to issue cheque/DD/R.T.G.S/ in favour of M/s ' + party + ' for Rs. ' + plain(net) + '/-  (' + rupeesInWords(net) + ') as '
    + (onAccount ? 'advance payment' : 'payment') + '/against Following Details -', left, y, right - left);
  text('Remark :', left, y, 9, bold); text(d.remarks ?? '', left + 44, y); y -= 10;

  // The reference rows.
  const top = y; hline(top); y -= 13;
  text('S. No.', left + 5, y); text('Ref Type', 128, y); text('Ref No', 300, y); rightText('Amount', 474, y); text('Remark', 497, y);
  y -= 6; hline(y);
  const items = allocations.length ? allocations : [{ kind: 'Account', amount: gross }];
  items.forEach((row, index) => {
    y -= 13;
    const type = row.kind === 'Account' ? 'On Account' : row.kind === 'Bill' ? 'Purchase Bill' : row.kind === 'Order' ? 'Purchase Order' : row.module ?? row.kind ?? '';
    const ref = references.get(row.reference) ?? (row.number ? formatIndentNumber(row.number) : '');
    if (row.kind !== 'Account') text(String(index + 1), left + 5, y);
    text(type, 82, y, 9, bold); text(ref, 237, y); rightText(plain(row.amount), 474, y, 9, bold);
  });
  y -= 8; hline(y);
  for (const x of [left, 75, 230, 400, 480, right]) vline(x, top, y);

  // Totals, with the party's balance in Diesel.
  const ledger = ledgerBalance ?? dieselLedgerBalance(rows, party);
  const totals = [['Total Amount :', plain(gross)], ['TDS Amount (%) :', tds ? plain(tds) + (r.tdsRate ? '  (' + r.tdsRate + '%)' : '') : ''],
    ['Rounding :', plain(cents(net - (gross - tds)))], ['Net Payable Amount :', plain(net)], ['Ledger Outstanding :', plain(ledger.amount) + ' ' + ledger.side]];
  y -= 4; const totalsTop = y; hline(y);
  for (const [label, value] of totals) { y -= 16; rightText(label, 394, y + 4, 9, bold); rightText(value, 474, y + 4, 9, bold); hline(y); }
  vline(left, totalsTop, y); vline(400, totalsTop, y); vline(480, totalsTop, y); vline(right, totalsTop, y);
  y -= 22;
  y = paragraph('Narration : ' + (d.narration ?? ''), left, y, right - left, 9.5); y -= 2;
  text('Bank Detail :', left, y, 9.5); page.drawLine({ start: { x: left, y: y - 2 }, end: { x: left + regular.widthOfTextAtSize('Bank Detail :', 9.5), y: y - 2 }, thickness: 0.6, color: ink }); y -= 14;
  for (const [label, value] of [['Bank Name', bank.bankName], ['Account No', bank.accountNo], ['IFSC Code', bank.ifsc], ['Account Type', bank.accountType]]) {
    if (!value) continue; text(label + ' :', left + 10, y); text(value, left + 90, y); y -= 12;
  }
  y -= 6;
  // Paid: the bank reference Treasury confirmed.
  if (r.utr || r.confirmedAt) { text('Paid : ' + [r.paymentMode, r.utr && 'UTR ' + r.utr, dmy(r.paymentDate), r.paymentBank].filter(Boolean).join(' · '), left, y, 9, bold); }
  return pdf.save();
}

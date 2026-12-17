// The transporter's debit note of a passed Freight bill as a PDF, in the company layout (A4, letterhead).
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { letterheadPainter } from './letterhead.mjs';
import { accountVendor } from './account-vendors.mjs';

const latin = value => String(value ?? '').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/₹/g, 'Rs.').replace(/·/g, '-').replace(/[^\x20-\x7e\xa0-\xff]/g, '?');
const shown = day => String(day ?? '').replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$3-$2-$1');
const two = value => Number(value || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export async function freightDebitNotePdf(note) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(latin('Debit Note ' + note.number));
  const regular = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const left = 40, right = 555, ink = rgb(0.1, 0.12, 0.16), muted = rgb(0.38, 0.42, 0.48), line = rgb(0.8, 0.83, 0.87), band = rgb(0.93, 0.95, 0.98), red = rgb(0.78, 0.16, 0.16);
  const letterhead = await letterheadPainter(pdf, { regular, bold, ink, line });
  let page = pdf.addPage([595, 842]), y = letterhead(page, 800);
  const text = (value, x, size = 10, font = regular, color = ink) => page.drawText(latin(value), { x, y, size, font, color });
  const rightText = (value, x, size = 10, font = regular, color = ink) => { const s = latin(value); page.drawText(s, { x: x - font.widthOfTextAtSize(s, size), y, size, font, color }); };
  const fit = (value, font, size, width) => { let s = latin(value); while (s.length > 1 && font.widthOfTextAtSize(s, size) > width) s = s.slice(0, -2) + '.'; return s; };
  const title = 'DEBIT NOTE';
  page.drawText(title, { x: (left + right) / 2 - bold.widthOfTextAtSize(title, 15) / 2, y, size: 15, font: bold, color: red });
  y -= 26;
  // Party on the left, the note's number and dates on the right.
  const vendor = accountVendor(note.party) ?? {};
  const top = y;
  text('To', left, 8.5, bold, muted); y -= 14;
  text(note.party, left, 11, bold); y -= 13;
  for (const value of [vendor.city, vendor.gstin ? 'GSTIN: ' + vendor.gstin : '', vendor.pan ? 'PAN: ' + vendor.pan : ''].filter(Boolean)) { text(value, left, 9.5); y -= 12; }
  const partyBottom = y;
  y = top;
  for (const [label, value] of [['Debit Note No.', note.number], ['Date', shown(note.day)], ['Location', note.location], ['Freight Advice', note.advice],
    ['Freight bill No.', note.bill], ['Freight bill date', shown(note.billDate)], ...(note.fromDate && note.toDate ? [['Period', shown(note.fromDate) + ' to ' + shown(note.toDate)]] : [])]) {
    if (!value) continue;
    text(label, 330, 8.5, bold, muted); text(fit(value, regular, 9.5, 140), 415, 9.5); y -= 13;
  }
  y = Math.min(y, partyBottom) - 12;
  text('We have debited your account as under, against your freight bill above:', left, 9.5, regular, muted); y -= 18;
  // Lines.
  const cols = [[left + 6, 'SN'], [left + 30, 'Particulars'], [395, 'Qty (L)'], [470, 'Rate (Rs.)'], [right - 6, 'Amount (Rs.)']];
  page.drawRectangle({ x: left, y: y - 6, width: right - left, height: 20, color: band });
  cols.forEach(([x, label], index) => index >= 2 ? rightText(label, x, 8.5, bold, muted) : text(label, x, 8.5, bold, muted));
  y -= 22;
  note.lines.forEach((row, index) => {
    if (y < 120) { page = pdf.addPage([595, 842]); y = letterhead(page, 800); }
    text(String(index + 1), left + 6, 9.5);
    text(fit(row.description, regular, 9.5, 300), left + 30, 9.5);
    if (row.qty !== '') rightText(Number(row.qty).toLocaleString('en-IN', { maximumFractionDigits: 3 }), 395, 9.5);
    if (row.rate !== '') rightText(Number(row.rate).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 4 }), 470, 9.5);
    rightText(two(row.amount), right - 6, 9.5);
    y -= 8; page.drawLine({ start: { x: left, y }, end: { x: right, y }, thickness: 0.5, color: line }); y -= 12;
  });
  page.drawRectangle({ x: 330, y: y - 8, width: right - 330, height: 22, color: rgb(0.08, 0.13, 0.24) });
  page.drawText('Debit note amount', { x: 338, y, size: 10.5, font: bold, color: rgb(1, 1, 1) });
  const total = latin('Rs. ' + two(note.amount));
  page.drawText(total, { x: right - 8 - bold.widthOfTextAtSize(total, 10.5), y, size: 10.5, font: bold, color: rgb(1, 1, 1) });
  y -= 26;
  text('Amount in words: ', left, 9.5, regular, muted);
  page.drawText(fit(note.words, bold, 9.5, right - left - 90), { x: left + regular.widthOfTextAtSize('Amount in words: ', 9.5), y, size: 9.5, font: bold, color: ink });
  y -= 24;
  for (const value of ['The amount above has been deducted from the freight payable on your bill.', 'Kindly pass the corresponding entry in your books.']) { text(value, left, 9, regular, muted); y -= 12; }
  y = Math.max(y - 40, 90);
  rightText('For Caliber Mining and Logistics Ltd', right, 9.5, bold); y -= 40;
  rightText('Authorised Signatory', right, 9, regular, muted);
  pdf.getPages().forEach((sheet, index, all) => sheet.drawText(latin('Generated from Diesel - Debit Note ' + note.number + ' - Page ' + (index + 1) + ' of ' + all.length),
    { x: left, y: 28, size: 7.5, font: regular, color: muted }));
  return pdf.save();
}

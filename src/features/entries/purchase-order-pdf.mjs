// A purchase order as a PDF, section by section in the order of the form.
import { breakupAmounts, percentText, vatPercent } from './assets/purchase-order-rates.js';
import { freightTypeName, inHouseTransporter } from './freight-modes.mjs';
// The transporter as saved, with the company's own code shown as its name.
export const transporterName = d => d?.transporter === inHouseTransporter.code ? inHouseTransporter.name : d?.transporter ?? '';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { purchaseOrderTotals, rupeesInWords } from './assets/purchase-order-totals.js';
import { accountVendor } from './account-vendors.mjs';
import { formatIndentNumber } from './indent-details.mjs';
import { review } from './review-masters.mjs';
import { locationName } from './site-locations.mjs';
import { letterheadPainter } from './letterhead.mjs';
import { istDate } from '../date-format/date-format.mjs';

// The built-in PDF fonts cover Latin text only; anything else is shown as "?" so the file always opens.
const latin = value => String(value ?? '').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/₹/g, 'Rs.')
  .replace(/[^\x20-\x7e\xa0-\xff]/g, '?');
const money = value => Number(value ?? 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const date = value => value ? String(value).split('-').reverse().join('-') : '';
const ist = (value, options) => value ? new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', ...options }).format(new Date(value)) : '';

// The figures of an order in today's layout: one Landed Rate, the P.O. Amount and its breakup by rate component.
// An order saved with footer heads (excise, VAT, round off) keeps its amount; its heads become rows of the breakup.
export function purchaseOrderFigures(doc) {
  const d = doc.data ?? {}, totals = purchaseOrderTotals(d), four = value => Math.round((value + Number.EPSILON) * 10000) / 10000;
  const litres = Number(d.litres ?? (d.kl ? d.kl * 1000 : 0)) || 0;
  // An order entered in KL carries its amount in what was worked out when it was saved.
  const total = totals.total || Number(doc.result?.value) || 0;
  const heads = totals.rows.filter(row => row.head && row.value);
  const landed = heads.length || !totals.netRate ? (litres > 0 ? four(total / litres) : 0) : totals.netRate;
  let breakup = breakupAmounts(d.rateBreakup, litres, total).map(row => ({ label: row.total ? 'Gross Invoice Rate / P.O. Amount' : row.label, rate: Number(row.rate) || 0, amount: row.amount, percent: row.percent }));
  if (!breakup.length && heads.length && litres > 0) breakup = [{ label: 'Basic rate', rate: totals.netRate, amount: totals.amount },
    ...heads.map(row => ({ label: (row.value < 0 ? 'Less: ' : '') + row.head, rate: four(Math.abs(row.value) / litres), amount: Math.abs(row.value) })),
    { label: 'Gross Invoice Rate / P.O. Amount', rate: landed, amount: total }];
  breakup = breakup.map((row, index, all) => ({ ...row, percent: row.percent ?? vatPercent(all, index) }));
  return { litres, total, landed, breakup };
}

// What the saved order and its PDF show, section by section in the order of the form. Payment has its own page.
export function purchaseOrderSheet(doc, sources = []) {
  const d = doc.data ?? {}, figures = purchaseOrderFigures(doc), vendor = accountVendor(d.supplier);
  const indent = sources.find(row => row.id === d.indent);
  return {
    number: formatIndentNumber(doc.number) || 'Draft', status: doc.status,
    sections: [
      ['Purchase Order Details', [['Location', locationName(doc.site)], ['Site', doc.site], ['PO Posting Date', date(doc.day)], ['PO No.', formatIndentNumber(doc.number) || 'Draft'], ['Expected Delivery Date', date(d.deliveryDate)], ['Undersigned (Employee)', d.undersigned]]],
      ['Indent', [['Indent No.', formatIndentNumber(indent?.number ?? '')], ['Lifting Location', d.depot]]],
      ['Vendor Details', [['Party / Vendor Name', d.supplier], ['Address', vendor?.address], ['Contact', vendor?.contact]]],
      ['Tax & Supply', [['Transaction Type', d.transactionType], ['Supply Nature', d.supplyNature], ['PO Type', d.type]]],
      ['Material Details', [['Particular', review.item], ['Diesel Qty (L)', figures.litres || ''], ['Gross Invoice Rate', figures.landed || ''], ['P.O. Amount', money(figures.total)]]],
    ],
    totals: [['P.O. Amount', money(figures.total)]],
    words: rupeesInWords(figures.total),
    // The rate components: label, rate per litre and amount for the order's quantity.
    breakup: figures.breakup.map(row => [row.label, percentText(row.percent), row.rate.toFixed(4), money(row.amount)]),
    closing: [
      ['Freight & Logistics', [['Lifting Location', d.depot], ['Freight Type', freightTypeName(d)], ['Transporter Name', transporterName(d)], ['Vehicle No.', d.vehicleNo], ['Freight Rate (Rs./L)', d.freightRate], ['Landing on Gross', d.loadingOnGross]]],
      ['Tolerance & Shortage', [['Tolerance (%)', d.tolerance], ['Shortage Deduction From', d.shortageFrom], ['Shortage Deduction Method', d.shortageMethod], ['Freight Deduction Rate', d.freightDeductionRate]]],
      ['Record Information', [['Creation Date', istDate(doc.created)],
        ['Creation Time', ist(doc.created, { hour: '2-digit', minute: '2-digit', hour12: true }).toUpperCase()], ['Created By', doc.createdBy]]],
    ],
  };
}

export const purchaseOrderPdf = (doc, sources) => purchaseOrdersPdf([doc], sources);

// Several purchase orders in one file, each starting on a new page.
export async function purchaseOrdersPdf(docs, sources) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(latin(docs.length === 1 ? 'Diesel Purchase Order ' + (docs[0].number || 'Draft') : 'Diesel Purchase Orders'));
  const labels = [];
  let sheet;
  const regular = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const left = 40, right = 555, ink = rgb(0.1, 0.12, 0.16), muted = rgb(0.38, 0.42, 0.48), line = rgb(0.8, 0.83, 0.87), band = rgb(0.93, 0.95, 0.98);
  const letterhead = await letterheadPainter(pdf, { regular, bold, ink, line });
  let page, y;
  const start = () => { page = pdf.addPage([595, 842]); y = 800; labels.push(sheet.number); };
  const room = height => { if (y - height < 50) start(); };
  const text = (value, x, size = 10, font = regular, color = ink) => page.drawText(latin(value), { x, y, size, font, color });
  const fit = (value, font, size, width) => {
    let shown = latin(value);
    while (shown.length > 1 && font.widthOfTextAtSize(shown, size) > width) shown = shown.slice(0, -2) + '.';
    return shown;
  };
  const wrap = (value, width) => {
    const lines = [];
    let current = '';
    for (const word of latin(value || '-').split(' ')) {
      const next = current ? current + ' ' + word : word;
      if (current && regular.widthOfTextAtSize(next, 10) > width) { lines.push(current); current = word; } else current = next;
    }
    return [...lines, current];
  };
  const heading = title => {
    room(60);
    page.drawRectangle({ x: left, y: y - 5, width: right - left, height: 18, color: band });
    text(title, left + 6, 10.5, bold);
    y -= 22;
  };
  // Label and value pairs, two to a line.
  const pairs = rows => {
    const half = (right - left) / 2, labelWidth = 118;
    for (let index = 0; index < rows.length; index += 2) {
      const cells = rows.slice(index, index + 2).map(([label, value]) => [label, wrap(String(value ?? ''), half - labelWidth - 12)]);
      const height = Math.max(...cells.map(([, lines]) => lines.length)) * 13 + 5;
      room(height);
      cells.forEach(([label, lines], column) => {
        const x = left + 6 + column * half;
        page.drawText(latin(label), { x, y, size: 8.5, font: bold, color: muted });
        lines.forEach((value, row) => page.drawText(value, { x: x + labelWidth, y: y - row * 13, size: 10, font: regular, color: ink }));
      });
      y -= height;
    }
    y -= 6;
  };
  const section = ([title, rows]) => { heading(title); pairs(rows); };

  for (const doc of docs) {
  sheet = purchaseOrderSheet(doc, sources);
  start();
  y = letterhead(page, 816) - 6;
  text('Diesel Purchase Order', left, 19, bold);
  const state = fit(sheet.status, bold, 10, 150);
  page.drawText(state, { x: right - bold.widthOfTextAtSize(state, 10), y, size: 10, font: bold, color: muted });
  y -= 18;
  text(sheet.number, left, 12);
  y -= 10;
  page.drawLine({ start: { x: left, y }, end: { x: right, y }, thickness: 1, color: line });
  y -= 20;
  sheet.sections.forEach(section);

  y -= 4;
  for (const [label, value] of sheet.totals) {
    room(16);
    const grand = label === 'P.O. Amount', font = grand ? bold : regular, size = grand ? 11.5 : 10;
    page.drawText(label, { x: 330, y, size, font, color: grand ? ink : muted });
    const shown = latin((label.startsWith('Landed') ? 'Rs. ' : 'Rs. ') + value);
    page.drawText(shown, { x: right - 6 - font.widthOfTextAtSize(shown, size), y, size, font, color: ink });
    y -= grand ? 18 : 15;
  }
  if (sheet.words) { room(30); text('PO Amount in Words', left + 6, 8.5, bold, muted); y -= 13; for (const row of wrap(sheet.words, right - left - 12)) { text(row, left + 6); y -= 13; } }
  if (sheet.breakup.length) {
    y -= 6; heading('Breakup of the P.O. Amount');
    const widths = [200, 70, 110, 135], line3 = (cells, font, color) => {
      room(16);
      let x = left + 6;
      cells.forEach((cell, index) => { const shown = fit(latin(cell), font, 9.5, widths[index] - 6); page.drawText(shown, { x: index ? x + widths[index] - 12 - font.widthOfTextAtSize(shown, 9.5) : x, y, size: 9.5, font, color }); x += widths[index]; });
      y -= 6; page.drawLine({ start: { x: left, y }, end: { x: right, y }, thickness: 0.5, color: line }); y -= 12;
    };
    line3(['Component', 'Rate', 'Rs. per litre', 'Amount (Rs.)'], bold, muted);
    sheet.breakup.forEach((row, index) => line3(row, index === sheet.breakup.length - 1 ? bold : regular, ink));
  }
  y -= 8;
  sheet.closing.forEach(section);

  }
  const pages = pdf.getPages();
  pages.forEach((sheetPage, index) => sheetPage.drawText(latin('Generated from Diesel · ' + labels[index] + ' · Page ' + (index + 1) + ' of ' + pages.length),
    { x: left, y: 28, size: 8, font: regular, color: muted }));
  return pdf.save();
}

// Any other register as a PDF table, on A3 or A4, landscape or portrait (A3 landscape unless chosen otherwise).
// Every column is printed: widths follow each column's contents and long text wraps inside its cell. The column headings
// repeat on every page; the first page carries the letterhead, the title, the filters used and when it was printed.
export async function registerPdf(title, head, rows, { size = 'a3', orientation = 'landscape', filters = '' } = {}) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(latin(title));
  const regular = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const sheet = size === 'a4' ? [595, 842] : [842, 1191], [pw, ph] = orientation === 'portrait' ? sheet : [sheet[1], sheet[0]];
  const left = 28, right = pw - 28, ink = rgb(0.1, 0.12, 0.16), muted = rgb(0.38, 0.42, 0.48), line = rgb(0.82, 0.85, 0.89);
  const blue = rgb(0.094, 0.373, 0.647), pale = rgb(0.902, 0.945, 0.984), stripe = rgb(0.975, 0.98, 0.99);
  const letterhead = await letterheadPainter(pdf, { regular, bold, ink, line });
  // Column widths: each column at least as wide as its longest word (a date, a number, a vehicle) so those never break,
  // the rest of the page shared by how long each column's text runs. When even the words do not fit, the text is smaller.
  const sample = rows.slice(0, 400), available = right - left, pad = 3;
  const word = index => Math.min(16, Math.max(4, ...String(head[index]).split(/\s+/).map(part => part.length), ...sample.map(row => Math.max(0, ...String(row[index] ?? '').split(/\s+/).map(part => part.length)))));
  const longest = head.map((name, index) => Math.min(42, Math.max(word(index), ...sample.map(row => String(row[index] ?? '').length))));
  let fontSize = head.length > 18 ? 7 : head.length > 12 ? 7.5 : 8.5;
  const charWidth = size => size * 0.56;
  const minimum = () => head.map((_, index) => word(index) * charWidth(fontSize) + pad * 2);
  while (fontSize > 5.5 && minimum().reduce((a, b) => a + b, 0) > available) fontSize -= 0.25;
  const floor = minimum(), spare = Math.max(0, available - floor.reduce((a, b) => a + b, 0));
  const extra = longest.map((length, index) => Math.max(0, length - word(index))), extraTotal = extra.reduce((a, b) => a + b, 0) || 1;
  const widths = floor.map((width, index) => width + spare * extra[index] / extraTotal);
  const lineGap = fontSize + 2.4;
  const wrap = (value, font, width) => {
    const words = latin(String(value ?? '')).split(/\s+/).filter(Boolean), out = [];
    let current = '';
    for (const word of words) {
      let piece = word;
      while (font.widthOfTextAtSize(piece, fontSize) > width - pad * 2 && piece.length > 1) {
        let cut = piece.length - 1; while (cut > 1 && font.widthOfTextAtSize(piece.slice(0, cut), fontSize) > width - pad * 2) cut--;
        if (current) { out.push(current); current = ''; }
        out.push(piece.slice(0, cut)); piece = piece.slice(cut);
      }
      const next = current ? current + ' ' + piece : piece;
      if (font.widthOfTextAtSize(next, fontSize) > width - pad * 2 && current) { out.push(current); current = piece; } else current = next;
    }
    if (current) out.push(current);
    return out.length ? out : [''];
  };
  let page, y, odd = false;
  const drawRow = (cells, font, color, fill) => {
    const lines = cells.map((cell, index) => wrap(cell, font, widths[index]));
    const height = Math.max(...lines.map(list => list.length)) * lineGap + pad * 2;
    if (y - height < 40) { start(); }
    if (fill) page.drawRectangle({ x: left, y: y - height, width: right - left, height, color: fill });
    let x = left;
    lines.forEach((list, index) => {
      list.forEach((text, n) => page.drawText(text, { x: x + pad, y: y - pad - fontSize - n * lineGap + 1.5, size: fontSize, font, color }));
      x += widths[index];
    });
    page.drawLine({ start: { x: left, y: y - height }, end: { x: right, y: y - height }, thickness: 0.4, color: line });
    y -= height;
  };
  const headings = () => drawRow(head, bold, rgb(1, 1, 1), blue);
  const start = () => {
    page = pdf.addPage([pw, ph]);
    y = pdf.getPageCount() === 1 ? letterhead(page, ph - 26) - 4 : ph - 30;
    if (pdf.getPageCount() === 1) {
      page.drawText(latin(title), { x: left, y, size: 15, font: bold, color: ink }); y -= 16;
      const printed = 'Printed ' + new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }).replace(/\//g, '-') + ' IST';
      page.drawText(latin(printed + (filters ? ' · Filters: ' + filters : '') + ' · ' + rows.length + ' record' + (rows.length === 1 ? '' : 's')), { x: left, y, size: 8.5, font: regular, color: muted }); y -= 12;
    }
    page.drawRectangle({ x: left, y: y - 1, width: right - left, height: 1, color: pale });
    headings();
  };
  start();
  for (const row of rows) { drawRow(row, regular, ink, odd ? stripe : null); odd = !odd; }
  if (!rows.length) page.drawText('No records.', { x: left, y: y - 16, size: 10, font: regular, color: muted });
  const pages = pdf.getPages(), label = (size === 'a4' ? 'A4' : 'A3') + ' ' + orientation;
  pages.forEach((sheetPage, index) => sheetPage.drawText('Generated from Diesel · ' + label + ' · Page ' + (index + 1) + ' of ' + pages.length, { x: left, y: 18, size: 7.5, font: regular, color: muted }));
  return pdf.save();
}

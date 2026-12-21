// A saved purchase order laid out like its form: the same cards in the same order, read rather than typed.
import { purchaseOrderSheet } from './purchase-order-pdf.mjs';
import { paymentPath } from './purchase-order-payment.mjs';

const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const shown = value => value === undefined || value === null || value === '' ? '—' : esc(value);

export function purchaseOrderView(doc, sources) {
  const sheet = purchaseOrderSheet(doc, sources);
  const card = ([title, rows], name, grid = '') => `<section class="order-card order-view-card order-${name}"><h2>${esc(title)}</h2><dl class="order-view-list ${grid}">${rows.map(([label, value]) =>
    `<div><dt>${esc(label)}</dt><dd>${shown(value)}</dd></div>`).join('')}</dl></section>`;
  const [details, indent, vendor, tax, material] = sheet.sections, [freight, tolerance, record] = sheet.closing;
  const cells = Object.fromEntries(material[1]);
  // Basic Rate and Basic Amount are the breakup's Basic rate row; an order with no breakup shows none.
  const basic = sheet.breakup.find(row => /^basic rate$/i.test(row[0]));
  // The person who prepared the order is named in the heading, as on the form.
  const detailRows = details[1].filter(([label]) => label !== 'Undersigned (Employee)');
  return `<div class="po-layout order-view">
    ${card([details[0], detailRows], 'details', 'po-detail-grid')}
    <div class="po-parties">${card(indent, 'indent', 'two')}${card(vendor, 'vendor')}</div>
    ${card(tax, 'tax', 'three')}
    <section class="order-card order-view-card order-material"><h2>Material Details</h2><div class="order-table"><table><thead><tr><th>#</th><th>Particular (Material Name)</th><th>HSN Code</th><th>Diesel Qty (L)</th>
      <th>Basic Rate</th><th>Basic Amount</th><th>GRN No.</th></tr></thead><tbody><tr><td>1</td><td>${shown(cells.Particular)}</td><td>—</td><td>${shown(cells['Diesel Qty (L)'])}</td><td>${shown(basic?.[1])}</td>
      <td>${basic ? `<output class="po-amount">₹ ${esc(basic[2])}</output>` : '—'}</td><td>—</td></tr></tbody></table></div></section>
    <div class="order-calc">
      ${sheet.breakup.length ? `<div class="order-table po-breakup"><table><caption>Breakup of the P.O. Amount</caption><thead><tr><th scope="col">Component</th><th scope="col">Rate</th><th scope="col">₹ per litre</th><th scope="col">Amount (₹)</th></tr></thead>
      <tbody>${sheet.breakup.map((row, index) => `<tr${index === sheet.breakup.length - 1 ? ' class="total"' : ''}><th scope="row">${esc(row[0])}</th><td>${esc(row[1])}</td><td>${esc(row[2])}</td><td>${esc(row[3])}</td></tr>`).join('')}</tbody></table></div>` : ''}
      <div class="order-totals po-total"><div class="grand"><span>P.O. Amount</span><output>₹ ${esc(sheet.totals[0][1])}</output></div>
        <div class="po-landed"><span>Gross Invoice Rate (₹/L)</span><output>${shown(cells['Landed Rate'])}</output></div>
        <div class="words"><span>PO Amount in Words</span><output>${shown(sheet.words)}</output></div></div></div>
    <div class="po-commercial">${card(freight, 'freight', 'four')}</div>
    <div class="order-terms">${card(tolerance, 'tolerance', 'four')}
      <section class="order-card order-view-card order-payment"><h2>Payment</h2><p class="po-pay-link"><a href="${esc(paymentPath(doc))}">Open the payment section →</a></p></section></div>
    ${card(record, 'information', 'order-view-record')}</div>`;
}
